#!/usr/bin/env python3
"""Gera web/dados/exemplo.json (modo demonstração) a partir da base de migração.

Formato: exatamente o da seção 4 de docs/CONTRATO_DADOS.md.

Uso (a partir da raiz do projeto ou de qualquer lugar):
    python3 web/tools/gerar_exemplo.py
    python3 web/tools/gerar_exemplo.py --csv dados/casos_migracao_html.csv --saida web/dados/exemplo.json

Observações sobre a base de origem
----------------------------------
* `jira_txt` traz o texto da célula Jira do painel antigo, ex.:
  "PROD-11823 0 tickets associados Parcial". Dele saem `tickets_associados`
  (só quando há uma única chave) e `causa_raiz`.
* Campos que a migração não tem (`cs_responsavel`, `tipo_cliente`,
  `slack_link`, `categoria`, `evidencia`, `confianca`, `motivo_sense`, `tag_cs`,
  `concorda_cs`…) ficam null; "-" vira null.
* `motivos` (raiz do JSON) vem de categorias/motivos_sense.csv, só os `ativa`,
  no formato { id, nome, grupo_id } (contrato v2.2, seção 4).
"""

import argparse
import csv
import json
import os
import re
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
CSV_PADRAO = os.path.join(RAIZ, "dados", "casos_migracao_html.csv")
SAIDA_PADRAO = os.path.join(RAIZ, "web", "dados", "exemplo.json")
MOTIVOS_PADRAO = os.path.join(RAIZ, "categorias", "motivos_sense.csv")

BRT = timezone(timedelta(hours=-3))

REGRA_PLANOS_TXT = "contém 'antigo', ou 'lite' + ('anual' ou 'semestral')"
STATUS_VALIDOS = {"A tratar", "Em andamento", "Concluído"}


def vazio_para_none(v):
    """'-', '—' e texto vazio viram None; o resto volta sem espaços nas pontas."""
    if v is None:
        return None
    v = v.strip()
    return None if v in ("", "-", "—", "–") else v


def plano_excluido(plano):
    p = (plano or "").lower()
    return "antigo" in p or ("lite" in p and ("anual" in p or "semestral" in p))


def sem_mensalidade(plano, cs=""):
    """Lite e Starter não têm mensalidade (valor não recorrente): mrr vazio, recorrente = NÃO."""
    p = (plano or "").lower()
    return "lite" in p or "starter" in p or (cs or "").strip().lower() == "starter"


def cat_por_nota(nota):
    if nota <= 6:
        return "detrator"
    if nota <= 8:
        return "neutro"
    return "promotor"


def normaliza_rel_jira(v):
    v = vazio_para_none(v)
    if v is None:
        return None
    t = v.lower()
    if t.startswith("não tem") or t.startswith("nao tem"):
        return "Não tem relação"
    if t.startswith("tem rela"):
        return "Tem relação"
    raise ValueError(f"jira_relacao desconhecido: {v!r}")


def ler_csv(caminho):
    with open(caminho, encoding="utf-8-sig", newline="") as f:
        linhas = list(csv.reader(f))
    cab, dados = linhas[0], [l for l in linhas[1:] if any(c.strip() for c in l)]
    faltam = {"data", "nota", "codigo", "plano", "jira_txt", "jira_chaves", "rel_jira", "status"} - set(cab)
    if faltam:
        raise ValueError(f"colunas ausentes no CSV: {sorted(faltam)}")
    registros = []
    for i, l in enumerate(dados, start=2):
        if len(l) != len(cab):
            raise ValueError(f"linha {i}: {len(l)} valores para {len(cab)} colunas — CSV desalinhado")
        registros.append(dict(zip(cab, l)))
    return registros


def ler_jira_txt(txt):
    """'PROD-11823 0 tickets associados Parcial' -> (0, 'Parcial')."""
    txt = txt or ""
    m = re.search(r"(?<![\w-])(\d+)\s+tickets?\s+associados?", txt)
    tickets = int(m.group(1)) if m else None
    causa = None
    m = re.search(r"(Efetiva|Parcial|Não identificado)\s*$", txt.strip())
    if m:
        causa = m.group(1)
    return tickets, causa


def ler_motivos(caminho):
    """Lê categorias/motivos_sense.csv e devolve só os motivos `ativa`: [{id, nome, grupo_id}]."""
    with open(caminho, encoding="utf-8-sig", newline="") as f:
        linhas = list(csv.DictReader(f))
    faltam = {"id", "nome", "grupo_id", "status"} - set(linhas[0].keys() if linhas else [])
    if faltam:
        raise ValueError(f"colunas ausentes em {os.path.basename(caminho)}: {sorted(faltam)}")
    return [
        {"id": l["id"].strip(), "nome": l["nome"].strip(), "grupo_id": l["grupo_id"].strip()}
        for l in linhas
        if l["status"].strip().lower() == "ativa"
    ]


def data_iso(dt):
    return dt.astimezone(BRT).replace(microsecond=0).isoformat()


def montar(registros):
    casos, excluidos, ids = [], 0, Counter()
    avisos = []
    for r in registros:
        codigo = (r["codigo"] or "").strip()
        data = (r["data"] or "").strip()[:10]
        plano = vazio_para_none(r["plano"])
        if plano_excluido(plano):
            excluidos += 1
            continue

        nota = int(r["nota"])
        cat = vazio_para_none(r.get("cat_nps")) or cat_por_nota(nota)
        if cat != cat_por_nota(nota):
            avisos.append(f"{codigo} {data}: cat_nps '{cat}' não bate com a nota {nota}; usando a derivada")
            cat = cat_por_nota(nota)

        base_id = f"MIG-{codigo}-{data}"
        ids[base_id] += 1
        id_caso = base_id if ids[base_id] == 1 else f"{base_id}-{ids[base_id]}"

        chaves = [c.strip() for c in re.split(r"[|,]", r.get("jira_chaves") or "") if vazio_para_none(c)]
        tickets, causa = ler_jira_txt(r.get("jira_txt"))
        if len(chaves) != 1:
            tickets = None
        for c in re.findall(r"[A-Z][A-Z0-9]+-\d+", r.get("jira_txt") or ""):
            if c not in chaves:
                avisos.append(f"{id_caso}: chave {c} está em jira_txt mas não em jira_chaves")

        status = vazio_para_none(r.get("status"))
        if status is not None and status not in STATUS_VALIDOS:
            avisos.append(f"{id_caso}: status_sense desconhecido {status!r}")

        mrr_txt = vazio_para_none(r.get("mrr"))
        casos.append({
            "id_caso": id_caso,
            "codigo": codigo,
            "cliente": vazio_para_none(r["cliente"]),
            "plano": plano,
            "mrr": None if sem_mensalidade(plano) else (round(float(mrr_txt), 2) if mrr_txt is not None else None),
            "recorrente": "NÃO" if sem_mensalidade(plano) else "SIM",
            "cs_responsavel": None,
            "tipo_cliente": None,
            "slack_link": None,
            "nota": nota,
            "data_resposta": data,
            "cat_nps": cat,
            "comentario": vazio_para_none(r.get("comentario")),
            "motivacao_comentario": vazio_para_none(r.get("motivacao")),
            "motivo_nota": vazio_para_none(r.get("motivo_nota")),
            "jira": [
                {
                    "chave": c,
                    "status": None,
                    "responsavel": None,
                    "atualizado_em": None,
                    "tickets_associados": tickets,
                }
                for c in chaves
            ],
            "jira_relacao": normaliza_rel_jira(r.get("rel_jira")),
            "causa_raiz": causa,
            "motivo_final": vazio_para_none(r.get("motivo_final")),
            "categoria": None,
            "categoria_sugerida": None,
            "motivo_sense": None,
            "tag_cs": None,
            "concorda_cs": None,
            "acao": vazio_para_none(r.get("acao")),
            "fontes_usadas": [],
            "evidencia": None,
            "confianca": None,
            "status_sense": status,
            "data_inicio": vazio_para_none(r.get("data_inicio")),
            "data_final": vazio_para_none(r.get("data_final")),
            "origem": "migracao",
        })
    return casos, excluidos, avisos


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--csv", default=CSV_PADRAO)
    ap.add_argument("--saida", default=SAIDA_PADRAO)
    ap.add_argument("--motivos", default=MOTIVOS_PADRAO)
    args = ap.parse_args()

    registros = ler_csv(args.csv)
    casos, excluidos, avisos = montar(registros)
    motivos = ler_motivos(args.motivos)

    snapshot = data_iso(datetime.fromtimestamp(os.path.getmtime(args.csv), tz=timezone.utc))
    saida = {
        "gerado_em": data_iso(datetime.now(timezone.utc)),
        "fonte_atualizada_em": {"slack": snapshot, "jira": snapshot, "sensedata": snapshot},
        "regras": {"planos_excluidos": REGRA_PLANOS_TXT, "excluidos_total": excluidos},
        "categorias": [],
        "motivos": motivos,
        "casos": casos,
        "disputar": None,
    }

    os.makedirs(os.path.dirname(os.path.abspath(args.saida)), exist_ok=True)
    with open(args.saida, "w", encoding="utf-8") as f:
        json.dump(saida, f, ensure_ascii=False, indent=1)
        f.write("\n")

    for a in avisos:
        print("aviso:", a, file=sys.stderr)
    cats = Counter(c["cat_nps"] for c in casos)
    print(f"{len(registros)} linhas lidas · {excluidos} excluídas pela regra de planos · {len(casos)} casos gravados")
    print(f"detratores {cats['detrator']} · neutros {cats['neutro']} · promotores {cats['promotor']} · "
          f"com Jira {sum(1 for c in casos if c['jira'])}")
    print(f"{len(motivos)} motivos do SenseData (ativos) na lista")
    print(f"saída: {os.path.relpath(args.saida)}")


if __name__ == "__main__":
    main()
