/*
 * Painel NPS Geral — Diagnóstico por Cliente (somente leitura).
 * JS puro, sem build. Consome GET <API_URL> (contrato, seção 4)
 * com o header X-Painel-Token, ou dados/exemplo.json no modo demonstração.
 */
(function () {
  'use strict';

  var CFG = window.PAINEL_CONFIG || {};
  var K_TOKEN = 'painel-nps.token';
  var K_TEMA = 'painel-nps.tema';
  var K_TEXTOS = 'painel-nps.textos-completos';
  var K_AGRUPAR = 'painel-nps.graficos-agrupar';
  var JIRA_BASE = CFG.JIRA_BASE || 'https://effecti.atlassian.net/browse/';
  var MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  var MESES_CURTOS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  var CAT_ROTULO = { detrator: 'Detrator', neutro: 'Neutro', promotor: 'Promotor' };
  var CAT_TOM = { detrator: 'error', neutro: 'warning', promotor: 'success' };
  var STATUS = [
    { v: 'A tratar', cls: 'st-tratar', tom: 'warning' },
    { v: 'Em andamento', cls: 'st-andamento', tom: 'accent' },
    { v: 'Concluído', cls: 'st-concluido', tom: 'success' },
    { v: '__sem', rot: 'Sem atividade', cls: 'st-sem', tom: 'neutral' }
  ];
  var CAUSA_TOM = { 'Efetiva': 'success', 'Parcial': 'warning', 'Não identificado': 'neutral' };
  var LIMITE_TICKETS_ALTO = 50;
  var LIMITE_CONFIANCA = 0.7;
  var TXT_CORTE = 110;
  var MT_LIMITE_INICIAL = 12;

  var S = {
    demo: false,
    token: null,
    dados: null,
    casos: [],
    filtrados: [],
    limites: { min: null, max: null },
    iniciado: false,
    f: { de: '', ate: '', cat: null, categoria: '', status: '', cs: '', tipo: '', plano: '', jira: '', busca: '' },
    ordem: { col: 'data', dir: 'desc' },
    abertos: {},
    agrupar: 'mes',
    dvLimite: 50,
    mtLimite: 12,
    rmLimite: 10,
    rmOrdem: 'n',
    rmSel: null // chave do motivo clicado no resumo; filtra só a tabela de diagnóstico
  };
  var RM_LIMITE_INICIAL = 10;

  /* ------------------------------------------------------------------
     Utilidades
     ------------------------------------------------------------------ */
  function $(id) { return document.getElementById(id); }

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function ls(acao, chave, valor) {
    try {
      if (acao === 'get') return window.localStorage.getItem(chave);
      if (acao === 'set') window.localStorage.setItem(chave, valor);
      if (acao === 'del') window.localStorage.removeItem(chave);
    } catch (e) { /* armazenamento indisponível: segue só em memória */ }
    return null;
  }

  function str(v) {
    if (v == null) return null;
    var s = String(v).trim();
    return (s === '' || s === '-' || s === '—' || s === '–') ? null : s;
  }

  function num(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var s = String(v).trim().replace(/\s|R\$/g, '');
    if (/^-?\d{1,3}(\.\d{3})*(,\d+)?$/.test(s) || /^-?\d+,\d+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    var n = parseFloat(s);
    return isFinite(n) ? n : null;
  }

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  /** Aceita AAAA-MM-DD (com ou sem hora) ou DD/MM/AAAA; devolve AAAA-MM-DD. */
  function dataISO(v) {
    var s = str(v);
    if (!s) return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = /^(\d{2})\/(\d{2})\/(\d{2,4})$/.exec(s);
    if (m) return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + m[2] + '-' + m[1];
    return null;
  }

  function hojeISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function ultimoDiaMes(ano, mes1) { return new Date(ano, mes1, 0).getDate(); }

  function fmtData(iso, longo) {
    if (!iso) return '';
    var p = iso.split('-');
    return p[2] + '/' + p[1] + '/' + (longo ? p[0] : p[0].slice(2));
  }

  function fmtDataHora(v) {
    var s = str(v);
    if (!s) return null;
    var d = new Date(s);
    if (isNaN(d.getTime())) return fmtData(dataISO(s), true) || s;
    try {
      return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return d.toLocaleString('pt-BR');
    }
  }

  function fmtMoeda(n, centavos) {
    if (n == null) return '';
    return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: centavos ? 2 : 0, maximumFractionDigits: centavos ? 2 : 0 });
  }

  function fmtInt(n) { return Number(n || 0).toLocaleString('pt-BR'); }

  function fmtPct(p) { return (Math.round(p * 1000) / 10).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%'; }

  function plural(n, um, varios) { return fmtInt(n) + ' ' + (n === 1 ? um : varios); }

  function normTxt(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  function urlSegura(u) {
    var s = str(u);
    return s && /^https:\/\//i.test(s) ? s : null;
  }

  function icone(nome, classe) {
    return '<svg class="ic ' + (classe || 'ic--sm') + '" aria-hidden="true"><use href="#i-' + nome + '"/></svg>';
  }

  function badge(texto, tom, opts) {
    opts = opts || {};
    return '<span class="arrow-badge ' + (opts.cls || '') + '" data-tone="' + tom + '" data-size="sm" data-shape="' + (opts.shape || 'pill') +
      '" data-variant="' + (opts.variant || 'soft') + '"' + (opts.title ? ' title="' + esc(opts.title) + '"' : '') + '>' + esc(texto) + '</span>';
  }

  function naoAplica() { return '<span class="muted" title="Promotor: não tem tratativa do CS">n/a</span>'; }

  function vazioCelula() { return '<span class="muted" aria-label="não preenchido">—</span>'; }

  /* ------------------------------------------------------------------
     Normalização dos dados (leitura tolerante)
     ------------------------------------------------------------------ */
  function catPorNota(n) { return n == null ? null : (n <= 6 ? 'detrator' : (n <= 8 ? 'neutro' : 'promotor')); }

  function normRelacao(v) {
    var s = normTxt(str(v));
    if (!s) return null;
    if (s.indexOf('nao tem') === 0) return 'Não tem relação';
    if (s.indexOf('tem rel') === 0) return 'Tem relação';
    return str(v);
  }

  function normStatus(v) {
    var s = normTxt(str(v));
    if (!s) return null;
    if (s === 'a tratar') return 'A tratar';
    if (s === 'em andamento') return 'Em andamento';
    if (s === 'concluido') return 'Concluído';
    return str(v);
  }

  function normCausa(v) {
    var s = normTxt(str(v));
    if (!s) return null;
    if (s === 'efetiva') return 'Efetiva';
    if (s === 'parcial') return 'Parcial';
    if (s.indexOf('nao identificad') === 0) return 'Não identificado';
    return str(v);
  }

  function normJira(v) {
    var lista = [];
    if (Array.isArray(v)) lista = v;
    else if (typeof v === 'string') lista = v.split(/[|,]/);
    var out = [];
    lista.forEach(function (j) {
      var o = (j && typeof j === 'object') ? j : { chave: j };
      var chave = str(o.chave || o.key);
      if (!chave) return;
      out.push({
        chave: chave.toUpperCase(),
        status: str(o.status),
        responsavel: str(o.responsavel),
        atualizado: dataISO(o.atualizado_em),
        tickets: num(o.tickets_associados),
        resumo: str(o.resumo),
        resolucao: str(o.resolucao)
      });
    });
    return out;
  }

  function normConfianca(v) {
    var n = num(v);
    if (n == null) return null;
    if (n > 1) n = n / 100;
    return Math.max(0, Math.min(1, n));
  }

  // Mostra só o plano: "Minha Effecti (Vip)" → "Vip"; "Minha Effecti" sem detalhe → vazio ("Sem plano").
  function planoCurto(v) {
    var p = str(v);
    if (!p) return p;
    var m = /^minha\s+effecti\s*(?:\((.*)\))?\s*$/i.exec(p);
    return m ? str(m[1]) : p;
  }

  /** Compara nomes de motivo ignorando caixa, acento e tudo que não for letra ou dígito (mesma regra do n8n, CONVENCOES 7.1). */
  function normMotivo(s) { return normTxt(s).replace(/[^a-z0-9]/g, ''); }

  /** concorda_cs: SIM → true, NÃO → false, vazio → null (falta o motivo ou a tag do CS). */
  function normConcorda(v) {
    if (v === true || v === false) return v;
    var s = normTxt(str(v));
    if (s === 'sim' || s === 'true') return true;
    if (s === 'nao' || s === 'false') return false;
    return null;
  }

  function normCaso(c) {
    if (!c || typeof c !== 'object') return null;
    var cons = normTxt(str(c.considerado));
    if (cons === 'nao' || c.considerado === false) return null;
    var nota = num(c.nota);
    var cat = str(c.cat_nps);
    cat = cat && CAT_ROTULO[cat.toLowerCase()] ? cat.toLowerCase() : catPorNota(nota);
    var sug = c.categoria_sugerida;
    if (sug && typeof sug === 'object') sug = sug.nome;
    var jira = normJira(c.jira != null ? c.jira : c.jira_chaves);
    var x = {
      id: str(c.id_caso),
      codigo: str(c.codigo),
      cliente: str(c.cliente),
      plano: planoCurto(c.plano),
      tipo: str(c.tipo_cliente),
      mrr: num(c.mrr),
      recorrente: normTxt(str(c.recorrente)) === 'nao' ? false : (normTxt(str(c.recorrente)) === 'sim' ? true : null),
      cs: str(c.cs_responsavel),
      respondente: str(c.respondente),
      slack: urlSegura(c.slack_link),
      nota: nota,
      data: dataISO(c.data_resposta),
      cat: cat,
      comentario: str(c.comentario),
      motivacao: str(c.motivacao_comentario),
      motivoNota: str(c.motivo_nota),
      jira: jira,
      relacao: normRelacao(c.jira_relacao),
      causa: normCausa(c.causa_raiz),
      motivoFinal: str(c.motivo_final),
      categoria: str(c.categoria),
      sugerida: str(sug),
      motivoSense: str(c.motivo_sense),
      tagCS: str(c.tag_cs),
      concorda: normConcorda(c.concorda_cs),
      acao: str(c.acao),
      fontes: Array.isArray(c.fontes_usadas) ? c.fontes_usadas.map(str).filter(Boolean)
        : (str(c.fontes_usadas) ? str(c.fontes_usadas).split('|').map(str).filter(Boolean) : []),
      evidencia: str(c.evidencia),
      confianca: normConfianca(c.confianca),
      status: normStatus(c.status_sense),
      inicio: dataISO(c.data_inicio),
      fim: dataISO(c.data_final),
      origem: normTxt(str(c.origem)) || null,
      // detalhes (linha expansível)
      lt: str(c.lt),
      origemResp: str(c.origem_resposta),
      threadQtd: num(c.thread_qtd),
      semCritica: normTxt(str(c.sem_critica)) === 'sim',
      playbookId: str(c.sense_playbook_id),
      senseBloco: str(c.sense_bloco),
      jiraPrincipal: str(c.jira_chave_principal),
      etapa: str(c.etapa_final),
      rodada: num(c.rodada),
      provisorio: normTxt(str(c.diagnostico_provisorio)) === 'sim',
      processadoEm: str(c.processado_em),
      naoAplica: false
    };
    // Promotor não tem tratativa do CS no SenseData: status e datas "não se aplica"
    if (x.cat === 'promotor') { x.naoAplica = true; x.status = null; x.inicio = null; x.fim = null; }
    if (!x.id) x.id = (x.codigo || '?') + '-' + (x.data || '?');
    x._busca = normTxt([x.cliente, x.codigo, x.comentario, x.motivoSense, x.tagCS, jira.map(function (j) { return j.chave; }).join(' ')].join(' '));
    return x;
  }

  /* ------------------------------------------------------------------
     Carregamento
     ------------------------------------------------------------------ */
  function ErroPainel(tipo, msg, extra) {
    this.tipo = tipo;
    this.message = msg || tipo;
    this.extra = extra;
  }
  ErroPainel.prototype = Object.create(Error.prototype);

  function buscarJSON(url, headers) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, CFG.TIMEOUT_MS || 30000) : null;
    var opts = { method: 'GET', headers: headers || {}, cache: 'no-store', credentials: 'omit', redirect: 'follow' };
    if (ctrl) opts.signal = ctrl.signal;
    return fetch(url, opts).then(function (r) {
      if (timer) clearTimeout(timer);
      if (r.status === 401 || r.status === 403) throw new ErroPainel('auth');
      if (!r.ok) throw new ErroPainel('http', null, r.status);
      return r.text();
    }, function (e) {
      if (timer) clearTimeout(timer);
      if (e && e.name === 'AbortError') throw new ErroPainel('timeout');
      throw new ErroPainel('rede');
    }).then(function (txt) {
      if (!txt || !txt.trim()) throw new ErroPainel('vazio');
      var json;
      try { json = JSON.parse(txt); } catch (e) { throw new ErroPainel('formato'); }
      // n8n às vezes embrulha a resposta em lista ou em { json: … }
      if (Array.isArray(json) && json.length === 1 && json[0] && typeof json[0] === 'object') json = json[0];
      if (json && json.json && !json.casos) json = json.json;
      if (!json || typeof json !== 'object' || !Array.isArray(json.casos)) throw new ErroPainel('formato');
      return json;
    });
  }

  function carregar() {
    mostrarApp();
    estadoCarregando();
    var p;
    if (S.demo) {
      p = buscarJSON(CFG.DEMO_URL || 'dados/exemplo.json', { 'Accept': 'application/json' });
    } else {
      p = buscarJSON(CFG.API_URL, { 'Accept': 'application/json', 'X-Painel-Token': S.token });
    }
    return p.then(receberDados).catch(tratarErro);
  }

  function receberDados(json) {
    S.dados = json;
    S.casos = json.casos.map(normCaso).filter(Boolean);
    S.motivosIdx = indiceMotivos(json);
    var datas = S.casos.map(function (c) { return c.data; }).filter(Boolean).sort();
    S.limites = { min: datas[0] || null, max: datas[datas.length - 1] || null };

    $('estado').innerHTML = '';
    $('painel').hidden = false;
    $('filtros').hidden = false;
    atualizarCabecalho();
    montarOpcoes();
    montarMeses();
    preencherLegenda();

    if (!S.casos.length) {
      $('estado').innerHTML = estadoHTML('inbox-01', 'Nenhum caso considerado na base ainda.',
        'A API respondeu, mas a lista de casos está vazia. Assim que o n8n gravar respostas do NPS, elas aparecem aqui.', false);
    }
    if (!S.iniciado) {
      S.iniciado = true;
      visaoInicial();
    } else {
      renderTudo();
    }
    medirFiltros();
  }

  function tratarErro(e) {
    var tipo = (e && e.tipo) || 'desconhecido';
    if (tipo === 'auth' && !S.demo) {
      ls('del', K_TOKEN);
      S.token = null;
      mostrarGate('Token inválido ou expirado. Confira o token e tente de novo.');
      return;
    }
    var titulo = 'Não foi possível carregar os dados.';
    var texto;
    if (tipo === 'rede') {
      texto = S.demo && location.protocol === 'file:'
        ? 'O navegador bloqueia a leitura de arquivos locais. Sirva a pasta web/ com “python3 -m http.server” e abra pelo endereço http://localhost.'
        : 'Sem resposta da API. Verifique a conexão; se persistir, a origem desta página pode não estar liberada no CORS do n8n.';
    } else if (tipo === 'timeout') {
      texto = 'A API demorou demais para responder. Tente de novo em instantes.';
    } else if (tipo === 'http') {
      texto = 'A API respondeu com erro (HTTP ' + esc(e.extra) + '). Tente de novo; se continuar, avise quem mantém o fluxo no n8n.';
    } else if (tipo === 'vazio') {
      titulo = 'A API respondeu sem conteúdo.';
      texto = 'O webhook não devolveu dados. Confira se o fluxo do n8n está ativo e respondendo com o JSON do painel.';
    } else if (tipo === 'formato') {
      titulo = 'Os dados chegaram em formato inesperado.';
      texto = 'A resposta não tem a lista “casos” do contrato. Confira a saída do webhook no n8n.';
    } else {
      texto = 'Erro inesperado: ' + esc(e && e.message);
      try { console.error(e); } catch (x) { /* sem console */ }
    }
    $('painel').hidden = !S.casos.length;
    $('estado').innerHTML = estadoHTML('alert-circle', titulo, texto, true);
    var b = $('estado-tentar');
    if (b) b.addEventListener('click', carregar);
    var s = $('estado-sair');
    if (s) s.addEventListener('click', sair);
  }

  function estadoCarregando() {
    if (S.casos.length) return; // recarga: mantém a tela atual
    $('painel').hidden = true;
    $('estado').innerHTML = '<div class="estado"><span class="spinner" aria-hidden="true"></span><p class="estado__titulo">Carregando casos…</p></div>';
  }

  function estadoHTML(ic, titulo, texto, comAcoes) {
    var acoes = '';
    if (comAcoes) {
      acoes = '<div class="estado__acoes"><button class="arrow-btn" type="button" id="estado-tentar" data-variant="primary" data-tone="accent" data-size="md">' +
        icone('refresh-01') + 'Tentar de novo</button>' +
        (!S.demo ? '<button class="arrow-btn" type="button" id="estado-sair" data-variant="secondary" data-tone="neutral" data-size="md">' + icone('logout-01') + 'Sair</button>' : '') +
        '</div>';
    }
    return '<div class="estado' + (comAcoes ? ' estado--erro' : '') + '"><span class="estado__icone">' + icone(ic, '') + '</span>' +
      '<p class="estado__titulo">' + esc(titulo) + '</p><p class="estado__texto">' + texto + '</p>' + acoes + '</div>';
  }

  /* ------------------------------------------------------------------
     Acesso (token)
     ------------------------------------------------------------------ */
  function lerTokenDoHash() {
    var h = location.hash || '';
    var m = /[#&]token=([^&]+)/.exec(h);
    if (!m) return;
    var t = '';
    try { t = decodeURIComponent(m[1]).trim(); } catch (e) { t = m[1].trim(); }
    if (t) { S.token = t; ls('set', K_TOKEN, t); }
    var resto = h.replace(/[#&]token=[^&]+/, '').replace(/^&/, '#');
    try { history.replaceState(null, '', location.pathname + location.search + (resto && resto !== '#' ? resto : '')); }
    catch (e) { location.hash = ''; }
  }

  function mostrarGate(erro) {
    $('app').hidden = true;
    $('gate').hidden = false;
    var box = $('gate-erro');
    var campo = $('gate-campo');
    if (erro) {
      $('gate-erro-txt').textContent = erro;
      box.hidden = false;
      campo.setAttribute('data-error', '');
      $('gate-token').setAttribute('aria-invalid', 'true');
      var card = $('gate-card');
      card.classList.remove('is-erro');
      void card.offsetWidth;
      if (!window.matchMedia || !window.matchMedia('(prefers-reduced-motion: reduce)').matches) card.classList.add('is-erro');
    } else {
      box.hidden = true;
      campo.removeAttribute('data-error');
      $('gate-token').removeAttribute('aria-invalid');
    }
    ocupado($('gate-entrar'), false);
    $('gate-token').value = '';
    $('gate-token').focus();
  }

  function mostrarApp() {
    $('gate').hidden = true;
    $('app').hidden = false;
    $('btn-sair').hidden = S.demo;
    $('pill-demo').hidden = !S.demo;
  }

  function ocupado(btn, sim) {
    if (!btn) return;
    btn.setAttribute('aria-busy', sim ? 'true' : 'false');
    btn.disabled = !!sim;
    var sp = btn.querySelector('.arrow-btn__spinner');
    if (sim && !sp) btn.insertAdjacentHTML('afterbegin', '<span class="arrow-btn__spinner" aria-hidden="true"></span>');
    if (!sim && sp) sp.remove();
  }

  function entrar(ev) {
    ev.preventDefault();
    var t = $('gate-token').value.trim();
    if (!t) { mostrarGate('Informe o token de acesso.'); return; }
    var btn = $('gate-entrar');
    ocupado(btn, true);
    buscarJSON(CFG.API_URL, { 'Accept': 'application/json', 'X-Painel-Token': t }).then(function (json) {
      S.token = t;
      ls('set', K_TOKEN, t);
      ocupado(btn, false);
      mostrarApp();
      receberDados(json);
      $('conteudo').focus();
    }).catch(function (e) {
      ocupado(btn, false);
      if (e && e.tipo === 'auth') { mostrarGate('Token inválido. Confira com quem administra o painel.'); return; }
      var msg = {
        rede: 'Sem resposta da API. Verifique a conexão ou se a origem desta página está liberada no CORS do n8n.',
        timeout: 'A API demorou demais para responder. Tente de novo.',
        vazio: 'A API respondeu sem conteúdo. Confira se o fluxo do n8n está ativo.',
        formato: 'A API respondeu em formato inesperado (falta a lista “casos”).',
        http: 'A API respondeu com erro (HTTP ' + (e && e.extra) + ').'
      }[e && e.tipo] || 'Erro inesperado ao acessar a API.';
      mostrarGate(msg);
    });
  }

  function sair() {
    ls('del', K_TOKEN);
    S.token = null;
    S.dados = null;
    S.casos = [];
    S.iniciado = false;
    $('painel').hidden = true;
    $('filtros').hidden = true;
    $('estado').innerHTML = '';
    mostrarGate();
  }

  /* ------------------------------------------------------------------
     Cabeçalho, opções de filtro e atalhos
     ------------------------------------------------------------------ */
  function atualizarCabecalho() {
    var f = (S.dados && S.dados.fonte_atualizada_em) || {};
    var partes = [];
    var nomes = { slack: 'Slack', nps: 'NPS', jira: 'Jira', sensedata: 'SenseData', movidesk: 'Movidesk' };
    Object.keys(nomes).forEach(function (k) {
      var v = fmtDataHora(f[k]);
      if (v) partes.push(nomes[k] + ' ' + v);
    });
    $('hdr-fontes').textContent = partes.length ? 'Fontes atualizadas em: ' + partes.join(' · ') : 'Data de atualização das fontes não informada.';
    var r = (S.dados && S.dados.regras) || {};
    var exc = num(r.excluidos_total);
    $('rodape-regras').textContent = 'Planos excluídos: ' + (str(r.planos_excluidos) || "nome contém 'antigo', ou 'lite' + ('anual' ou 'semestral')") +
      (exc != null ? ' — ' + plural(exc, 'resposta ficou', 'respostas ficaram') + ' de fora.' : '.') +
      (S.demo ? ' Modo demonstração: base de migração, sem conexão com a API.' : '');
  }

  function contar(lista, fn) {
    var m = {};
    lista.forEach(function (c) { var k = fn(c); m[k] = (m[k] || 0) + 1; });
    return m;
  }

  function preencherSelect(sel, todos, opcoes, valorAtual) {
    var html = '<option value="">' + esc(todos) + '</option>';
    opcoes.forEach(function (o) {
      html += '<option value="' + esc(o.v) + '">' + esc(o.rot) + (o.n != null ? ' (' + fmtInt(o.n) + ')' : '') + '</option>';
    });
    sel.innerHTML = html;
    var existe = opcoes.some(function (o) { return o.v === valorAtual; });
    sel.value = existe ? valorAtual : '';
    return sel.value;
  }

  function opcoesDe(campo, rotSem) {
    var m = contar(S.casos, function (c) { return c[campo] || '__sem'; });
    var ops = Object.keys(m).filter(function (k) { return k !== '__sem'; })
      .sort(function (a, b) { return a.localeCompare(b, 'pt-BR', { sensitivity: 'base', numeric: true }); })
      .map(function (k) { return { v: k, rot: k, n: m[k] }; });
    if (m.__sem) ops.push({ v: '__sem', rot: rotSem, n: m.__sem });
    return ops;
  }

  function montarOpcoes() {
    // Categoria de motivo: categorias do contrato + as que aparecem nos casos
    var m = contar(S.casos, function (c) { return c.categoria || (c.sugerida ? '__sugerida' : '__sem'); });
    var nomes = {};
    ((S.dados && S.dados.categorias) || []).forEach(function (k) { var n = str(k && k.nome); if (n) nomes[n] = true; });
    Object.keys(m).forEach(function (k) { if (k.indexOf('__') !== 0) nomes[k] = true; });
    var ops = Object.keys(nomes).sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); })
      .map(function (k) { return { v: k, rot: k, n: m[k] || 0 }; });
    var nSug = S.casos.filter(function (c) { return c.sugerida; }).length;   // v2.5: a sugestão é de MOTIVO; o caso já tem a categoria (grupo)
    if (nSug) ops.push({ v: '__sugerida', rot: 'Com motivo sugerido (aguarda aprovação)', n: nSug });
    if (m.__sem) ops.push({ v: '__sem', rot: 'Sem categoria', n: m.__sem });
    S.f.categoria = preencherSelect($('f-categoria'), 'Todas', ops, S.f.categoria);

    var ms = contar(S.casos.filter(function (c) { return !c.naoAplica; }), function (c) { return c.status || '__sem'; });
    var opsSt = STATUS.map(function (s) { return { v: s.v, rot: s.rot || s.v, n: ms[s.v] || 0 }; });
    Object.keys(ms).forEach(function (k) {
      if (!STATUS.some(function (s) { return s.v === k; })) opsSt.splice(opsSt.length - 1, 0, { v: k, rot: k, n: ms[k] });
    });
    S.f.status = preencherSelect($('f-status'), 'Todos', opsSt, S.f.status);

    S.f.cs = preencherSelect($('f-cs'), 'Todos', opcoesDe('cs', 'Sem responsável'), S.f.cs);
    S.f.tipo = preencherSelect($('f-tipo'), 'Todos', opcoesDe('tipo', 'Não informado'), S.f.tipo);
    S.f.plano = preencherSelect($('f-plano'), 'Todos', opcoesDe('plano', 'Sem plano'), S.f.plano);

    var nj = S.casos.filter(function (c) { return c.jira.length && !c.semCritica; }).length;
    S.f.jira = preencherSelect($('f-jira'), 'Todos', [
      { v: 'com', rot: 'Com card no Jira', n: nj },
      { v: 'sem', rot: 'Sem card no Jira', n: S.casos.length - nj }
    ], S.f.jira);
  }

  function intervaloMes(ym) {
    var p = ym.split('-');
    var ano = +p[0], mes = +p[1];
    var ate = ym + '-' + pad(ultimoDiaMes(ano, mes));
    var hoje = hojeISO();
    if (hoje.slice(0, 7) === ym) ate = hoje; // mês vigente vai só até hoje
    return { de: ym + '-01', ate: ate };
  }

  function montarMeses() {
    var m = contar(S.casos.filter(function (c) { return c.data; }), function (c) { return c.data.slice(0, 7); });
    var meses = Object.keys(m).sort();
    var html = '';
    meses.forEach(function (ym) {
      var p = ym.split('-');
      var rot = MESES_CURTOS[+p[1] - 1] + '/' + p[0].slice(2);
      html += '<button class="chip" type="button" data-mes="' + ym + '" aria-pressed="false" title="' + MESES[+p[1] - 1] + ' de ' + p[0] + ' · ' +
        plural(m[ym], 'resposta', 'respostas') + '">' + rot + '</button>';
    });
    $('f-meses').innerHTML = html;
  }

  function marcarMes() {
    var ativo = null;
    Array.prototype.forEach.call($('f-meses').querySelectorAll('.chip'), function (b) {
      var r = intervaloMes(b.getAttribute('data-mes'));
      var full = b.getAttribute('data-mes') + '-' + pad(ultimoDiaMes(+b.getAttribute('data-mes').slice(0, 4), +b.getAttribute('data-mes').slice(5, 7)));
      var on = S.f.de === r.de && (S.f.ate === r.ate || S.f.ate === full);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on) ativo = b;
    });
    if (ativo && ativo.scrollIntoView && !S._mesRolado) {
      S._mesRolado = true;
      var cont = $('f-meses');
      cont.scrollLeft = ativo.offsetLeft - cont.clientWidth + ativo.offsetWidth + 16;
    }
  }

  /* ------------------------------------------------------------------
     Filtros
     ------------------------------------------------------------------ */
  function passa(c, f, semPeriodo) {
    if (!semPeriodo) {
      if (f.de && (!c.data || c.data < f.de)) return false;
      if (f.ate && (!c.data || c.data > f.ate)) return false;
    }
    if (f.cat === null) { if (c.cat === 'promotor') return false; }
    else if (f.cat !== 'todos' && c.cat !== f.cat) return false;
    if (f.categoria) {
      if (f.categoria === '__sem') { if (c.categoria || c.sugerida) return false; }
      else if (f.categoria === '__sugerida') { if (!c.sugerida) return false; }
      else if (c.categoria !== f.categoria) return false;
    }
    if (f.status && (c.naoAplica || (c.status || '__sem') !== f.status)) return false;
    if (f.cs && (c.cs || '__sem') !== f.cs) return false;
    if (f.tipo && (c.tipo || '__sem') !== f.tipo) return false;
    if (f.plano && (c.plano || '__sem') !== f.plano) return false;
    var temCard = c.jira.length > 0 && !c.semCritica; // promotor sem crítica: card do cliente não conta
    if (f.jira === 'com' && !temCard) return false;
    if (f.jira === 'sem' && temCard) return false;
    if (f.busca) {
      var termos = normTxt(f.busca).split(/\s+/).filter(Boolean);
      for (var i = 0; i < termos.length; i++) if (c._busca.indexOf(termos[i]) < 0) return false;
    }
    return true;
  }

  function visaoInicial() {
    var hoje = hojeISO();
    S.f.de = hoje.slice(0, 7) + '-01';
    S.f.ate = hoje;
    var aviso = '';
    var n = S.casos.filter(function (c) { return passa(c, S.f); }).length;
    if (!n && S.limites.max) {
      var ym = S.limites.max.slice(0, 7);
      var r = intervaloMes(ym);
      S.f.de = r.de;
      S.f.ate = r.ate;
      var p = ym.split('-');
      aviso = 'Sem casos em ' + MESES[new Date().getMonth()] + '/' + new Date().getFullYear() + ' ainda — exibindo ' +
        MESES[+p[1] - 1] + '/' + p[0] + ', último mês com dados.';
    }
    $('aviso-periodo-txt').textContent = aviso;
    $('aviso-periodo').hidden = !aviso;
    sincronizarControles();
    renderTudo();
  }

  function limpar() {
    S.rmSel = null;
    S.f = { de: S.limites.min || '', ate: S.limites.max || '', cat: null, categoria: '', status: '', cs: '', tipo: '', plano: '', jira: '', busca: '' };
    $('aviso-periodo').hidden = true;
    sincronizarControles();
    renderTudo();
  }

  function sincronizarControles() {
    $('f-de').value = S.f.de;
    $('f-ate').value = S.f.ate;
    if (S.limites.min) { $('f-de').min = S.limites.min; $('f-ate').min = S.limites.min; }
    $('f-busca').value = S.f.busca;
    [['f-categoria', 'categoria'], ['f-status', 'status'], ['f-cs', 'cs'], ['f-tipo', 'tipo'], ['f-plano', 'plano'], ['f-jira', 'jira']].forEach(function (p) {
      $(p[0]).value = S.f[p[1]];
      if ($(p[0]).value !== S.f[p[1]]) S.f[p[1]] = $(p[0]).value;
    });
  }

  function marcarControles() {
    Array.prototype.forEach.call(document.querySelectorAll('#f-cat .seg__btn'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-cat') === S.f.cat ? 'true' : 'false');
    });
    $('f-cat-dica').textContent = S.f.cat === null ? 'Padrão: detratores + neutros' : 'Clique de novo para voltar ao padrão';
    var avancados = ['categoria', 'status', 'cs', 'tipo', 'plano', 'jira', 'busca'];
    var n = 0;
    avancados.forEach(function (k) { if (S.f[k]) n++; });
    ['f-categoria', 'f-status', 'f-cs', 'f-tipo', 'f-plano', 'f-jira', 'f-busca'].forEach(function (id, i) {
      $(id).classList.toggle('is-ativo', !!S.f[avancados[i]]);
    });
    $('f-mais-n').hidden = !n;
    $('f-mais-n').textContent = n;
    marcarMes();
  }

  function resumoFiltro() {
    var p = [];
    if (S.f.de || S.f.ate) p.push('Período ' + (fmtData(S.f.de, true) || 'início') + ' a ' + (fmtData(S.f.ate, true) || 'hoje'));
    p.push(S.f.cat === null ? 'Detratores e neutros' : (S.f.cat === 'todos' ? 'Todas as notas' : CAT_ROTULO[S.f.cat] + 'es'));
    var rot = function (id) { var s = $(id); return s.options[s.selectedIndex] ? s.options[s.selectedIndex].text.replace(/\s\(\d[\d.]*\)$/, '') : ''; };
    if (S.f.categoria) p.push('Categoria: ' + rot('f-categoria'));
    if (S.f.status) p.push('Status: ' + rot('f-status'));
    if (S.f.cs) p.push('CS: ' + rot('f-cs'));
    if (S.f.tipo) p.push('Tipo: ' + rot('f-tipo'));
    if (S.f.plano) p.push('Plano: ' + rot('f-plano'));
    if (S.f.jira) p.push(rot('f-jira'));
    if (S.f.busca) p.push('Busca: “' + S.f.busca + '”');
    return p.join(' · ');
  }

  /* ------------------------------------------------------------------
     Renderização
     ------------------------------------------------------------------ */
  function renderTudo() {
    S.filtrados = S.casos.filter(function (c) { return passa(c, S.f); });
    ordenar(S.filtrados);
    marcarControles();
    renderTotais();
    renderGraficos();
    renderResumoMotivos();
    renderTabela();
    renderMotivos();
  }

  function renderTotais() {
    var L = S.filtrados;
    var n = L.length;
    $('exibindo').innerHTML = 'Exibindo <strong>' + fmtInt(n) + '</strong> de ' + plural(S.casos.length, 'caso', 'casos');
    $('resumo-filtro').textContent = resumoFiltro();

    $('k-casos').textContent = fmtInt(n);
    var cats = contar(L, function (c) { return c.cat; });
    $('k-casos-sub').textContent = plural(cats.detrator || 0, 'detrator', 'detratores') + ' · ' +
      plural(cats.neutro || 0, 'neutro', 'neutros') + ' · ' + plural(cats.promotor || 0, 'promotor', 'promotores');

    var notas = L.filter(function (c) { return c.nota != null; });
    var kn = $('k-nota');
    if (notas.length) {
      var media = notas.reduce(function (s, c) { return s + c.nota; }, 0) / notas.length;
      kn.textContent = media.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      kn.classList.remove('kpi__valor--vazio');
    } else {
      kn.textContent = 'sem dados';
      kn.classList.add('kpi__valor--vazio');
    }

    // casos sem mensalidade (recorrente = NÃO, mrr null) não entram na soma
    var mrr = L.reduce(function (s, c) { return s + (c.recorrente === false || c.mrr == null ? 0 : c.mrr); }, 0);
    $('k-mrr').textContent = fmtMoeda(mrr, true);
    $('k-mrr').title = fmtMoeda(mrr, true);
    ajustarKpis();

    var comJira = L.filter(function (c) { return c.jira.length && !c.semCritica; });
    var rel = L.filter(function (c) { return c.relacao === 'Tem relação'; }).length;
    $('k-jira').textContent = fmtInt(comJira.length);
    $('k-jira-sub').textContent = (n ? fmtPct(comJira.length / n) + ' dos casos' : 'sem casos') + ' · ' + plural(rel, 'com relação com a nota', 'com relação com a nota');

    var cc = concordancia(L);
    var ka = $('k-agente-cs');
    ka.textContent = cc.pct == null ? '—' : fmtPct(cc.pct);
    ka.classList.toggle('kpi__valor--vazio', cc.pct == null);
    $('k-agente-cs-sub').textContent = cc.base
      ? plural(cc.sim, 'caso em que o motivo do agente bate', 'casos em que o motivo do agente bate') + ' com a tag do CS, de ' + fmtInt(cc.base) + ' com os dois preenchidos'
      : 'nenhum caso tem o motivo do agente e a tag do CS ao mesmo tempo';

    // promotores não têm tratativa do CS: ficam fora da distribuição por status
    var LS = L.filter(function (c) { return !c.naoAplica; });
    var ns = LS.length;
    var ms = contar(LS, function (c) { return c.status || '__sem'; });
    var pilha = '', leg = '', aria = [];
    STATUS.forEach(function (s) {
      var q = ms[s.v] || 0;
      var rot = s.rot || s.v;
      if (q && ns) pilha += '<span class="' + s.cls + '" style="width:' + (q / ns * 100).toFixed(2) + '%" title="' + esc(rot) + ': ' + q + '"></span>';
      aria.push(rot + ' ' + q);
      leg += '<li><button type="button" class="' + s.cls + '" data-status="' + esc(s.v) + '" aria-pressed="' + (S.f.status === s.v ? 'true' : 'false') + '">' +
        '<i aria-hidden="true"></i>' + esc(rot) + ' <b>' + fmtInt(q) + '</b></button></li>';
    });
    $('k-status-pilha').innerHTML = pilha;
    $('k-status-pilha').setAttribute('aria-label', 'Distribuição por status: ' + aria.join(', '));
    $('k-status-leg').innerHTML = leg;
  }

  /** Reduz a fonte do valor do KPI até caber inteiro no card (nunca corta com reticências). */
  function ajustarKpis() {
    Array.prototype.forEach.call(document.querySelectorAll('.kpi__valor'), function (el) {
      el.style.fontSize = '';
      if (!el.clientWidth) return;
      var px = parseFloat(window.getComputedStyle(el).fontSize) || 32;
      while (el.scrollWidth > el.clientWidth + 1 && px > 16) { px -= 2; el.style.fontSize = px + 'px'; }
    });
  }

  /* ---------- Evolução no período (gráficos) ---------- */
  var SERIES_NPS = [
    { k: 'd', rot: 'Detratores', cls: 'viz-d' },
    { k: 'n', rot: 'Neutros', cls: 'viz-n' },
    { k: 'p', rot: 'Promotores', cls: 'viz-p' }
  ];

  function segundaFeira(iso) {
    var d = new Date(iso + 'T12:00:00');
    var dia = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - dia);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function somaDiasISO(iso, n) {
    var d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  /** Agrupa os casos por mês ou por semana (escolha do usuário, S.agrupar). Usa todos os filtros, menos a Categoria NPS. */
  function serieTemporal() {
    var f = {}; Object.keys(S.f).forEach(function (k) { f[k] = S.f[k]; }); f.cat = 'todos';
    var L = S.casos.filter(function (c) { return c.data && passa(c, f); });
    var de = S.f.de || S.limites.min, ate = S.f.ate || S.limites.max;
    if (!de || !ate || !L.length) return { semanal: false, pontos: [], total: L.length };
    var semanal = S.agrupar === 'semana';
    var chave = semanal ? segundaFeira : function (d) { return d.slice(0, 7); };
    var pontos = [], idx = {};
    var k = chave(de), fim = chave(ate), guarda = 0;
    while (k <= fim && guarda++ < 400) {
      var p = { k: k, d: 0, n: 0, p: 0, mrrD: 0, mrrN: 0 };
      if (semanal) { var p2 = k.split('-'); p.rot = p2[2] + '/' + p2[1]; p.rotLongo = 'Semana de ' + fmtData(k, true); }
      else { var pm = k.split('-'); p.rot = MESES_CURTOS[+pm[1] - 1] + '/' + pm[0].slice(2); p.rotLongo = MESES[+pm[1] - 1] + ' de ' + pm[0]; }
      idx[k] = p; pontos.push(p);
      if (semanal) k = somaDiasISO(k, 7);
      else { var a = +k.slice(0, 4), m = +k.slice(5, 7) + 1; if (m > 12) { m = 1; a++; } k = a + '-' + pad(m); }
    }
    L.forEach(function (c) {
      var p = idx[chave(c.data)];
      if (!p || !c.cat) return;
      var s = c.cat === 'detrator' ? 'd' : (c.cat === 'neutro' ? 'n' : 'p');
      p[s]++;
      var mrr = c.recorrente === false || c.mrr == null ? 0 : c.mrr;
      if (s === 'd') p.mrrD += mrr; else if (s === 'n') p.mrrN += mrr;
    });
    pontos.forEach(function (p) {
      p.total = p.d + p.n + p.p;
      p.nps = p.total ? Math.round((p.p - p.d) / p.total * 100) : null;
      p.mrr = p.mrrD + p.mrrN;
    });
    return { semanal: semanal, pontos: pontos, total: L.length };
  }

  function escalaBonita(max, inteiro) {
    if (!(max > 0)) return { max: 1, passo: 1 };
    var bruto = max / 4, mag = Math.pow(10, Math.floor(Math.log(bruto) / Math.LN10)), r = bruto / mag;
    var passo = (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * mag;
    if (inteiro) passo = Math.max(1, Math.ceil(passo)); // contagem: só números inteiros no eixo
    return { max: Math.ceil(max / passo) * passo, passo: passo };
  }

  function moedaCurta(v) {
    if (Math.abs(v) >= 1e6) return 'R$ ' + (v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mi';
    if (Math.abs(v) >= 1e3) return 'R$ ' + (v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil';
    return 'R$ ' + fmtInt(v);
  }

  /** Barra com o topo arredondado (4px) e a base reta no eixo. */
  function barraPath(x, y, w, h, arred) {
    if (h <= 0) return '';
    var r = arred ? Math.min(4, w / 2, h) : 0;
    return 'M' + x + ',' + (y + h) + 'V' + (y + r) + (r ? 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y : '') +
      'H' + (x + w - r) + (r ? 'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) : '') + 'V' + (y + h) + 'Z';
  }

  /**
   * Gráfico SVG de uma série temporal.
   * tipo 'pilha': barras empilhadas (series[].k nos pontos); tipo 'linha': uma série (campo), domínio fixo opcional.
   */
  function graficoSVG(box, pontos, cfg) {
    var W = Math.max(260, box.clientWidth || 320), H = 220;
    var m = { t: 12, r: cfg.tipo === 'linha' ? 40 : 12, b: 28, l: cfg.margemEsq || 40 };
    var iw = W - m.l - m.r, ih = H - m.t - m.b, n = pontos.length;
    var banda = iw / Math.max(n, 1);
    var bw = Math.max(4, Math.min(36, banda * 0.6));
    var ymin, ymax, ticks = [];
    if (cfg.dominio) { ymin = cfg.dominio[0]; ymax = cfg.dominio[1]; for (var t = ymin; t <= ymax; t += cfg.passo) ticks.push(t); }
    else {
      var maxV = 0;
      pontos.forEach(function (p) { var v = cfg.tipo === 'pilha' ? cfg.series.reduce(function (s, x) { return s + (p[x.k] || 0); }, 0) : (p[cfg.campo] || 0); if (v > maxV) maxV = v; });
      var e = escalaBonita(maxV, cfg.inteiro); ymin = 0; ymax = e.max; for (var t2 = 0; t2 <= ymax + 1e-9; t2 += e.passo) ticks.push(t2);
    }
    var y = function (v) { return m.t + ih - (v - ymin) / (ymax - ymin) * ih; };
    var xc = function (i) { return m.l + banda * i + banda / 2; };
    var s = '<svg class="viz" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(cfg.aria) + '">';
    ticks.forEach(function (t) {
      s += '<line class="viz__grade' + (t === 0 && ymin < 0 ? ' viz__zero' : '') + '" x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + y(t).toFixed(1) + '" y2="' + y(t).toFixed(1) + '"/>' +
        '<text class="viz__eixo" x="' + (m.l - 6) + '" y="' + (y(t) + 4).toFixed(1) + '" text-anchor="end">' + esc(cfg.fmtEixo ? cfg.fmtEixo(t) : fmtInt(t)) + '</text>';
    });
    var passoRot = Math.ceil(n / Math.max(1, Math.floor(iw / 56)));
    pontos.forEach(function (p, i) {
      if (i === n - 1 || (i % passoRot === 0 && n - 1 - i >= passoRot)) s += '<text class="viz__eixo" x="' + xc(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(p.rot) + '</text>';
    });
    if (cfg.tipo === 'pilha') {
      pontos.forEach(function (p, i) {
        var base = y(0), x0 = xc(i) - bw / 2;
        var vis = cfg.series.filter(function (sr) { return (p[sr.k] || 0) > 0; });
        vis.forEach(function (sr, j) {
          var h = (p[sr.k] / (ymax - ymin)) * ih;
          var gap = j < vis.length - 1 ? 0 : 0;
          var hh = Math.max(0, h - (j > 0 ? 2 : 0)); // 2px de respiro entre segmentos
          s += '<path class="' + sr.cls + '" d="' + barraPath(x0, base - h, bw, hh + gap, j === vis.length - 1) + '"/>';
          base -= h;
        });
      });
    } else {
      var pts = [];
      pontos.forEach(function (p, i) { if (p[cfg.campo] != null) pts.push([xc(i), y(p[cfg.campo]), p[cfg.campo]]); });
      var dPath = '';
      pontos.forEach(function (p, i) { if (p[cfg.campo] == null) return; dPath += (dPath && pontos[i - 1] && pontos[i - 1][cfg.campo] != null ? 'L' : 'M') + xc(i).toFixed(1) + ',' + y(p[cfg.campo]).toFixed(1); });
      s += '<path class="viz__linha" d="' + dPath + '"/>';
      pts.forEach(function (q) { s += '<circle class="viz__ponto" cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="4"/>'; });
      if (pts.length) { var u = pts[pts.length - 1]; s += '<text class="viz__rotulo" x="' + (u[0] + 8).toFixed(1) + '" y="' + (u[1] + 4).toFixed(1) + '">' + esc(cfg.fmtValor(u[2])) + '</text>'; }
    }
    s += '<line class="viz__mira" x1="0" x2="0" y1="' + m.t + '" y2="' + (m.t + ih) + '" hidden/>';
    pontos.forEach(function (p, i) {
      s += '<rect class="viz__alvo" data-i="' + i + '" x="' + (m.l + banda * i).toFixed(1) + '" y="' + m.t + '" width="' + banda.toFixed(1) + '" height="' + ih + '"/>';
    });
    s += '</svg><div class="viz__dica" role="status" hidden></div>';
    box.innerHTML = s;
    var svg = box.querySelector('svg'), dica = box.querySelector('.viz__dica'), mira = box.querySelector('.viz__mira');
    function mostrar(i) {
      var p = pontos[i];
      dica.innerHTML = cfg.dica(p);
      dica.hidden = false;
      mira.setAttribute('x1', xc(i)); mira.setAttribute('x2', xc(i)); mira.removeAttribute('hidden');
      var esq = xc(i) + 12;
      dica.style.left = Math.min(esq, W - dica.offsetWidth - 4) + 'px';
      if (esq + dica.offsetWidth > W - 4) dica.style.left = Math.max(4, xc(i) - dica.offsetWidth - 12) + 'px';
      dica.style.top = '8px';
    }
    function esconder() { dica.hidden = true; mira.setAttribute('hidden', ''); }
    svg.addEventListener('mousemove', function (e) { var r = e.target.closest('.viz__alvo'); if (r) mostrar(+r.getAttribute('data-i')); });
    svg.addEventListener('mouseleave', esconder);
  }

  function linhaDica(rot, valor, cls) {
    return '<div class="viz__dica-lin">' + (cls ? '<i class="viz__chave ' + cls + '" aria-hidden="true"></i>' : '') + '<span>' + esc(rot) + '</span><b>' + valor + '</b></div>';
  }

  function renderGraficos() {
    var box = $('graficos');
    if (!box) return;
    var T = serieTemporal();
    var P = T.pontos;
    Array.prototype.forEach.call(document.querySelectorAll('#gr-agrupar .seg__btn'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-agrupar') === S.agrupar ? 'true' : 'false');
    });
    $('gr-sub').textContent = (T.semanal ? 'Por semana (começando na segunda-feira)' : 'Por mês') + ' · todas as notas, com os demais filtros da página (o botão Detratores/Neutros/Promotores não se aplica aqui).';
    if (!P.length) {
      ['gr-respostas', 'gr-nps', 'gr-mrr'].forEach(function (id) { $(id).innerHTML = '<p class="viz__vazio">Sem respostas no período.</p>'; });
      $('gr-tabela').innerHTML = '';
      return;
    }
    var tot = { d: 0, n: 0, p: 0 };
    P.forEach(function (p) { tot.d += p.d; tot.n += p.n; tot.p += p.p; });
    $('gr-leg').innerHTML = SERIES_NPS.map(function (s) {
      return '<li><i class="viz__chave ' + s.cls + '" aria-hidden="true"></i>' + esc(s.rot) + ' <b>' + fmtInt(tot[s.k]) + '</b></li>';
    }).join('');
    graficoSVG($('gr-respostas'), P, {
      tipo: 'pilha', inteiro: true, series: SERIES_NPS, aria: 'Respostas por período, empilhadas por categoria NPS',
      dica: function (p) {
        return '<div class="viz__dica-tit">' + esc(p.rotLongo) + '</div>' +
          linhaDica('Detratores', fmtInt(p.d), 'viz-d') + linhaDica('Neutros', fmtInt(p.n), 'viz-n') + linhaDica('Promotores', fmtInt(p.p), 'viz-p') +
          linhaDica('Total', fmtInt(p.total));
      }
    });
    graficoSVG($('gr-nps'), P, {
      tipo: 'linha', campo: 'nps', dominio: [-100, 100], passo: 50, aria: 'NPS por período, de -100 a 100',
      fmtValor: function (v) { return (v > 0 ? '+' : '') + v; }, fmtEixo: function (v) { return (v > 0 ? '+' : '') + v; },
      dica: function (p) {
        return '<div class="viz__dica-tit">' + esc(p.rotLongo) + '</div>' +
          linhaDica('NPS', p.nps == null ? 'sem respostas' : (p.nps > 0 ? '+' : '') + p.nps) +
          linhaDica('Respostas', fmtInt(p.total)) +
          (p.total ? linhaDica('Promotores − detratores', fmtPct(p.p / p.total) + ' − ' + fmtPct(p.d / p.total)) : '');
      }
    });
    graficoSVG($('gr-mrr'), P, {
      tipo: 'pilha', margemEsq: 64, aria: 'MRR em risco por período: detratores e neutros',
      series: [{ k: 'mrrD', rot: 'Detratores', cls: 'viz-d' }, { k: 'mrrN', rot: 'Neutros', cls: 'viz-n' }],
      fmtEixo: moedaCurta,
      dica: function (p) {
        return '<div class="viz__dica-tit">' + esc(p.rotLongo) + '</div>' +
          linhaDica('Detratores', fmtMoeda(p.mrrD, true), 'viz-d') + linhaDica('Neutros', fmtMoeda(p.mrrN, true), 'viz-n') +
          linhaDica('Total', fmtMoeda(p.mrr, true));
      }
    });
    // tabela equivalente (acessibilidade e conferência)
    $('gr-tabela').innerHTML = '<table class="tabela viz__tabela"><thead><tr><th scope="col">Período</th><th scope="col" class="num">Detratores</th><th scope="col" class="num">Neutros</th>' +
      '<th scope="col" class="num">Promotores</th><th scope="col" class="num">Total</th><th scope="col" class="num">NPS</th><th scope="col" class="num">MRR em risco</th></tr></thead><tbody>' +
      P.map(function (p) {
        return '<tr><th scope="row">' + esc(p.rotLongo) + '</th><td class="num">' + fmtInt(p.d) + '</td><td class="num">' + fmtInt(p.n) + '</td><td class="num">' + fmtInt(p.p) +
          '</td><td class="num">' + fmtInt(p.total) + '</td><td class="num">' + (p.nps == null ? '—' : (p.nps > 0 ? '+' : '') + p.nps) + '</td><td class="num">' + fmtMoeda(p.mrr, true) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  /* ---------- Resumo por motivo (acima do caso a caso) ---------- */

  /**
   * Um motivo por caso, para os percentuais somarem 100%:
   * motivo do agente → motivo sugerido pelo agente → 1ª tag do CS → sem motivo.
   * Casos "sem crítica" ficam num grupo próprio. Promotores não entram.
   */
  var RM_SEM_CRITICA = '__sem_critica', RM_SEM_MOTIVO = '__sem_motivo';
  function motivoDoCaso(c, idx) {
    if (c.semCritica) return { k: RM_SEM_CRITICA, nome: 'Comentário sem crítica', fonte: 'especial' };
    var nome = c.motivoSense, fonte = 'agente';
    if (!nome && c.sugerida) { nome = c.sugerida; fonte = 'sugerido'; }
    if (!nome && c.tagCS) { nome = str(c.tagCS.split('|')[0]); fonte = 'cs'; }
    var k = nome ? normMotivo(nome) : '';
    if (!k) return { k: RM_SEM_MOTIVO, nome: 'Ainda sem motivo classificado', fonte: 'especial' };
    var ref = idx[k];
    return { k: (fonte === 'sugerido' ? 'sug:' : '') + k, nome: ref ? ref.nome : nome, grupo: ref ? ref.grupo : (fonte === 'sugerido' ? c.categoria : null), fonte: fonte };
  }

  function resumoMotivos(L, idx) {
    var mapa = {}, tot = { n: 0, d: 0, ne: 0, mrr: 0, agente: 0, sugerido: 0, cs: 0, especial: 0 }, promotores = 0;
    L.forEach(function (c) {
      if (c.cat !== 'detrator' && c.cat !== 'neutro') { if (c.cat === 'promotor') promotores++; return; }
      var m = motivoDoCaso(c, idx);
      var it = mapa[m.k] || (mapa[m.k] = { k: m.k, nome: m.nome, grupo: m.grupo || null, sugerido: m.fonte === 'sugerido', especial: m.fonte === 'especial', n: 0, d: 0, ne: 0, mrr: 0 });
      var mrr = c.recorrente === false || c.mrr == null ? 0 : c.mrr;
      it.n++; it.mrr += mrr; if (c.cat === 'detrator') it.d++; else it.ne++;
      tot.n++; tot.mrr += mrr; if (c.cat === 'detrator') tot.d++; else tot.ne++;
      tot[m.fonte]++;
    });
    var campo = S.rmOrdem === 'mrr' ? 'mrr' : 'n', outro = campo === 'mrr' ? 'n' : 'mrr';
    var itens = Object.keys(mapa).map(function (k) { return mapa[k]; }).sort(function (a, b) {
      return (a.especial - b.especial) || (b[campo] - a[campo]) || (b[outro] - a[outro]) || a.nome.localeCompare(b.nome, 'pt-BR');
    });
    return { itens: itens, tot: tot, promotores: promotores };
  }

  function barraPct(p, cls) {
    return '<span class="rm-pct"><span class="rm-barra' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><span style="width:' + (p > 0 ? Math.max(1.5, p * 100) : 0).toFixed(1) + '%"></span></span>' +
      '<span class="rm-pct__v">' + fmtPct(p) + '</span></span>';
  }

  /** Casos da tabela de diagnóstico: o recorte inteiro ou, com um motivo selecionado, só detratores/neutros desse motivo. */
  function casosTabela() {
    if (!S.rmSel) return S.filtrados;
    var idx = S.motivosIdx || {};
    return S.filtrados.filter(function (c) {
      return (c.cat === 'detrator' || c.cat === 'neutro') && motivoDoCaso(c, idx).k === S.rmSel;
    });
  }

  function nomeMotivoSel() {
    var idx = S.motivosIdx || {}, nome = '';
    S.filtrados.some(function (c) {
      if (c.cat !== 'detrator' && c.cat !== 'neutro') return false;
      var m = motivoDoCaso(c, idx);
      if (m.k !== S.rmSel) return false;
      nome = m.nome; return true;
    });
    return nome;
  }

  /** Seleciona (ou desmarca, se for o mesmo) um motivo do resumo e filtra a tabela de diagnóstico. */
  function alternarMotivo(k, rolar) {
    S.rmSel = (!k || S.rmSel === k) ? null : k;
    renderResumoMotivos();
    renderTabela();
    if (S.rmSel) {
      var linhas = document.querySelectorAll('#resumo-motivos tr[data-rm]');
      for (var i = 0; i < linhas.length; i++) {
        if (linhas[i].getAttribute('data-rm') === S.rmSel) { linhas[i].focus({ preventScroll: true }); break; }
      }
      if (rolar) {
        var reduz = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        $('secao-diagnostico').scrollIntoView({ behavior: reduz ? 'auto' : 'smooth', block: 'start' });
      }
    }
  }

  function renderResumoMotivos() {
    var box = $('resumo-motivos');
    Array.prototype.forEach.call(document.querySelectorAll('#rm-ordem .seg__btn'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-ordem') === S.rmOrdem ? 'true' : 'false');
    });
    var R = resumoMotivos(S.filtrados, S.motivosIdx || {});
    var T = R.tot;
    // a seleção só vale enquanto a linha existir no resumo (filtros mudaram → limpa)
    if (S.rmSel && !R.itens.some(function (it) { return it.k === S.rmSel; })) S.rmSel = null;
    if (!T.n) {
      $('rm-sub').textContent = 'Detratores e neutros do recorte agrupados por motivo, com quantidade, MRR e peso de cada um.';
      box.innerHTML = '<div class="vazio">' + icone('inbox-01', 'ic--lg') +
        '<p class="vazio__titulo">Nenhum detrator ou neutro neste recorte.</p>' +
        '<p>O resumo por motivo só considera detratores e neutros' + (R.promotores ? ' (' + plural(R.promotores, 'promotor ficou de fora', 'promotores ficaram de fora') + ')' : '') +
        '. Amplie o período ou troque a categoria NPS.</p></div>';
      return;
    }
    // Destaque em linguagem simples: o principal motivo e o de maior MRR
    var reais = R.itens.filter(function (it) { return !it.especial; });
    var topN = reais.slice().sort(function (a, b) { return b.n - a.n || b.mrr - a.mrr; })[0];
    var topM = reais.slice().sort(function (a, b) { return b.mrr - a.mrr || b.n - a.n; })[0];
    var destaque = '';
    if (topN) {
      destaque = 'Principal motivo: <strong>' + esc(topN.nome) + '</strong>, com ' + plural(topN.n, 'caso', 'casos') + ' (' + fmtPct(topN.n / T.n) + ')';
      if (topM && topM !== topN && topM.mrr > 0) destaque += '. Maior MRR em risco: <strong>' + esc(topM.nome) + '</strong>, ' + fmtMoeda(topM.mrr, true) + (T.mrr ? ' (' + fmtPct(topM.mrr / T.mrr) + ')' : '');
      else if (topN.mrr > 0 && T.mrr) destaque += ' e ' + fmtMoeda(topN.mrr, true) + ' de MRR (' + fmtPct(topN.mrr / T.mrr) + ')';
      destaque += '.';
    }
    var sub = plural(T.n, 'caso', 'casos') + ' (' + plural(T.d, 'detrator', 'detratores') + ' · ' + plural(T.ne, 'neutro', 'neutros') + ') em ' +
      plural(reais.length, 'motivo', 'motivos') + '. Segue os filtros da página' + (R.promotores ? '; promotores não entram' : '') + '. Clique num motivo para ver só os casos dele no diagnóstico abaixo.';
    $('rm-sub').textContent = sub;

    // primeiros S.rmLimite + o motivo selecionado (mesmo além do limite) + as linhas especiais, na ordem original
    var vis = R.itens.filter(function (it, i) { return i < S.rmLimite || it.k === S.rmSel || it.especial; });
    var linhas = vis.map(function (it) {
      var nome = '<span class="rm-nome">' + esc(it.nome) + (it.sugerido ? ' ' + badge('sugerido', 'warning', { variant: 'outline', title: 'Motivo proposto pelo agente — aguarda aprovação humana' }) : '') + '</span>' +
        (it.grupo ? '<small class="rm-grupo">' + esc(it.grupo) + '</small>' : '');
      var sel = it.k === S.rmSel;
      return '<tr class="rm-clicavel' + (it.especial ? ' rm-especial' : '') + (sel ? ' is-sel' : '') + '" data-rm="' + esc(it.k) + '" tabindex="0"' + (sel ? ' aria-current="true"' : '') +
        ' title="' + (sel ? 'Clique para voltar a mostrar todos os casos' : 'Clique para ver só os casos deste motivo no diagnóstico') + '">' +
        '<th scope="row" class="rm-c-motivo">' + nome + (sel ? '<span class="sr-only"> (selecionado: o diagnóstico abaixo mostra só este motivo)</span>' : '') + '</th>' +
        '<td class="num rm-c-n"><strong>' + fmtInt(it.n) + '</strong><small class="rm-split">' + fmtInt(it.d) + ' D · ' + fmtInt(it.ne) + ' N</small></td>' +
        '<td class="rm-c-pct">' + barraPct(it.n / T.n) + '</td>' +
        '<td class="num rm-c-mrr">' + fmtMoeda(it.mrr, true) + '</td>' +
        '<td class="rm-c-pct">' + barraPct(T.mrr ? it.mrr / T.mrr : 0, 'rm-barra--mrr') + '</td></tr>';
    }).join('');
    var nReais = reais.length, ocultos = nReais - vis.filter(function (it) { return !it.especial; }).length;
    var mais = ocultos > 0
      ? '<button type="button" class="arrow-btn mais-linhas rm-mais" id="rm-mais" data-variant="secondary" data-tone="accent" data-size="sm">Mostrar todos os motivos (' + fmtInt(ocultos) + ' restantes)</button>'
      : (S.rmLimite > RM_LIMITE_INICIAL && nReais > RM_LIMITE_INICIAL
        ? '<button type="button" class="arrow-btn mais-linhas rm-mais" id="rm-menos" data-variant="ghost" data-tone="accent" data-size="sm">Mostrar só os principais</button>' : '');

    var fontes = [];
    if (T.agente) fontes.push(plural(T.agente, 'caso classificado pelo agente', 'casos classificados pelo agente'));
    if (T.sugerido) fontes.push(fmtInt(T.sugerido) + ' com motivo sugerido (aguarda aprovação)');
    if (T.cs) fontes.push(fmtInt(T.cs) + ' pela tag do CS (ainda sem diagnóstico do agente)');
    if (T.especial) fontes.push(fmtInt(T.especial) + ' sem motivo ou sem crítica');

    box.innerHTML = (destaque ? '<p class="rm-destaque">' + icone('information-circle-contained') + '<span>' + destaque + '</span></p>' : '') +
      '<div class="rm-scroll"><table class="tabela rm-tabela">' +
      '<caption class="sr-only">Detratores e neutros por motivo: quantidade de casos, percentual dos casos, MRR em risco e percentual do MRR.</caption>' +
      '<thead><tr><th scope="col">Motivo<span class="th-sub">Grupo (categoria)</span></th>' +
      '<th scope="col" class="num"' + (S.rmOrdem === 'n' ? ' aria-sort="descending"' : '') + '>Casos<span class="th-sub">Detr. · Neutros</span></th>' +
      '<th scope="col">% dos casos</th>' +
      '<th scope="col" class="num"' + (S.rmOrdem === 'mrr' ? ' aria-sort="descending"' : '') + '>MRR em risco<span class="th-sub">Soma das mensalidades</span></th>' +
      '<th scope="col">% do MRR</th></tr></thead>' +
      '<tbody>' + linhas + '</tbody>' +
      '<tfoot><tr><th scope="row">Total</th><td class="num"><strong>' + fmtInt(T.n) + '</strong><small class="rm-split">' + fmtInt(T.d) + ' D · ' + fmtInt(T.ne) + ' N</small></td>' +
      '<td class="num">100%</td><td class="num"><strong>' + fmtMoeda(T.mrr, true) + '</strong></td><td class="num">' + (T.mrr ? '100%' : '—') + '</td></tr></tfoot>' +
      '</table></div>' +
      '<div class="rm-rodape">' + mais + '<p class="rm-nota">Um motivo por caso: o do agente; sem ele, o sugerido pelo agente; sem ele, a 1ª tag do CS. ' +
      esc(fontes.join(' · ')) + '. MRR sem Lite/Starter, mesma regra do KPI.</p></div>';

    var bm = $('rm-mais'), bn = $('rm-menos');
    if (bm) bm.addEventListener('click', function () { S.rmLimite = 999; renderResumoMotivos(); });
    if (bn) bn.addEventListener('click', function () { S.rmLimite = RM_LIMITE_INICIAL; renderResumoMotivos(); });
  }

  /* ---------- Motivos do SenseData (2º nível) ---------- */

  /** % de casos em que o motivo do agente bate com a tag do CS, só entre os que têm os dois (concorda_cs preenchido). */
  function concordancia(L) {
    var com = L.filter(function (c) { return c.concorda === true || c.concorda === false; });
    var sim = com.filter(function (c) { return c.concorda === true; }).length;
    return { base: com.length, sim: sim, pct: com.length ? sim / com.length : null };
  }

  /** Lista da raiz (`motivos`) → { nome normalizado: { nome, grupo } }, com o grupo já traduzido para o nome da categoria. */
  function indiceMotivos(dados) {
    var lista = dados && Array.isArray(dados.motivos) ? dados.motivos : [];
    var cats = {};
    ((dados && Array.isArray(dados.categorias)) ? dados.categorias : []).forEach(function (k) {
      var id = str(k && k.id), nome = str(k && k.nome);
      if (id && nome) cats[id] = nome;
    });
    var idx = {};
    lista.forEach(function (m) {
      var o = (m && typeof m === 'object') ? m : { nome: m };
      var nome = str(o.nome);
      if (!nome) return;
      var gid = str(o.grupo_id);
      idx[normMotivo(nome)] = { nome: nome, grupo: gid ? (cats[gid] || gid) : null };
    });
    return idx;
  }

  /** Ranking dos motivos nos casos recebidos (já filtrados pela página). */
  /** Ranking dos motivos nos casos recebidos (já filtrados): quantos casos o agente classificou (n) e quantos o CS marcou na tag (cs). */
  function rankingMotivos(L, idx) {
    var mapa = {}, comMotivo = 0, comTag = 0;
    function item(nome) {
      var k = normMotivo(nome);
      if (!k) return null;
      var ref = idx[k];
      return mapa[k] || (mapa[k] = { nome: ref ? ref.nome : nome, grupo: ref ? ref.grupo : null, n: 0, cs: 0 });
    }
    L.forEach(function (c) {
      if (c.motivoSense) { var it = item(c.motivoSense); if (it) { it.n++; comMotivo++; } }
      if (c.tagCS) {
        var vistos = {}, contou = false;
        c.tagCS.split('|').forEach(function (t) {
          var nome = str(t); if (!nome || vistos[normMotivo(nome)]) return;
          vistos[normMotivo(nome)] = true;
          var it2 = item(nome); if (it2) { it2.cs++; contou = true; }
        });
        if (contou) comTag++;
      }
    });
    var itens = Object.keys(mapa).map(function (k) { return mapa[k]; })
      .sort(function (a, b) { return (b.n + b.cs) - (a.n + a.cs) || b.n - a.n || a.nome.localeCompare(b.nome, 'pt-BR'); });
    return { itens: itens, comMotivo: comMotivo, comTag: comTag, total: L.length };
  }

  function renderMotivos() {
    var box = $('motivos');
    var R = rankingMotivos(S.filtrados, S.motivosIdx || {});
    if (!R.itens.length) {
      box.innerHTML = '<div class="painel"><div class="vazio">' + icone('inbox-01', 'ic--lg') +
        '<p class="vazio__titulo">Nenhum caso deste recorte tem motivo do SenseData.</p>' +
        '<p>O motivo vem de duas fontes: a tag que o CS marca na atividade “Motivo da nota” do playbook (lida pelo WF2) e o motivo que o agente escolhe no diagnóstico (WF5). ' +
        'Promotores e casos do painel antigo não têm playbook; casos ainda não diagnosticados não têm o motivo do agente. Amplie o período ou ajuste os filtros.</p></div></div>';
      return;
    }
    var max = R.itens.reduce(function (mx, it) { return Math.max(mx, it.n, it.cs); }, 1);
    var vis = R.itens.slice(0, S.mtLimite);
    var linhas = '';
    vis.forEach(function (it) {
      linhas += '<div class="ranking__linha"><span class="ranking__nome ranking__nome--duplo" title="' + esc(it.nome + (it.grupo ? ' — grupo: ' + it.grupo : '')) + '">' +
        '<span>' + esc(it.nome) + '</span>' + (it.grupo ? '<small>' + esc(it.grupo) + '</small>' : '') + '</span>' +
        '<span class="ranking__duas" aria-hidden="true">' +
          '<span class="ranking__trilha"><span style="width:' + (it.n ? Math.max(2, it.n / max * 100) : 0).toFixed(1) + '%"></span></span>' +
          '<span class="ranking__trilha ranking__trilha--cs"><span style="width:' + (it.cs ? Math.max(2, it.cs / max * 100) : 0).toFixed(1) + '%"></span></span></span>' +
        '<span class="ranking__val ranking__val--duas"><span>Agente ' + fmtInt(it.n) + '</span><span>CS ' + fmtInt(it.cs) + '</span></span></div>';
    });
    var resto = R.itens.length - vis.length;
    var mais = resto > 0
      ? '<button type="button" class="arrow-btn mais-linhas" id="mt-mais" data-variant="secondary" data-tone="accent" data-size="sm">Mostrar todos (' + fmtInt(resto) + ' restantes)</button>'
      : (S.mtLimite > MT_LIMITE_INICIAL && R.itens.length > MT_LIMITE_INICIAL
        ? '<button type="button" class="arrow-btn mais-linhas" id="mt-menos" data-variant="ghost" data-tone="accent" data-size="sm">Mostrar só os principais</button>' : '');
    box.innerHTML = '<div class="painel"><h3 class="painel__titulo">Casos por motivo</h3>' +
      '<p class="painel__sub">De ' + plural(R.total, 'caso exibido', 'casos exibidos') + ': ' + plural(R.comMotivo, 'tem', 'têm') + ' motivo do agente e ' +
      plural(R.comTag, 'tem', 'têm') + ' tag do CS. O grupo (abaixo do nome) é a categoria esperada para o motivo. Segue os filtros da página.</p>' +
      '<ul class="ranking__leg"><li><i class="ranking__chave"></i>Agente (diagnóstico)</li><li><i class="ranking__chave ranking__chave--cs"></i>CS (tag no playbook)</li></ul>' +
      '<div class="ranking">' + linhas + '</div>' + mais + '</div>';
    var bm = $('mt-mais'), bn = $('mt-menos');
    if (bm) bm.addEventListener('click', function () { S.mtLimite = 999; renderMotivos(); });
    if (bn) bn.addEventListener('click', function () { S.mtLimite = MT_LIMITE_INICIAL; renderMotivos(); });
  }

  /* ---------- Tabela ---------- */
  var COLS = [
    { id: 'codigo', rot: 'Nº Cliente', cls: 'c-cod', ord: function (c) { return num(c.codigo) != null ? num(c.codigo) : c.codigo; } },
    { id: 'cliente', rot: 'Cliente', cls: 'c-cli', ord: function (c) { return c.cliente; } },
    { id: 'plano', rot: 'Plano', cls: 'c-plano', ord: function (c) { return c.plano; } },
    { id: 'mrr', rot: 'MRR', cls: 'c-mrr', ord: function (c) { return c.mrr; } },
    { id: 'nota', rot: 'Nota', cls: 'c-nota', ord: function (c) { return c.nota; } },
    { id: 'data', rot: 'Data', cls: 'c-data', ord: function (c) { return c.data; } },
    { id: 'comentario', rot: 'Comentário do cliente', sub: 'Pesquisa · Slack', cls: 'c-longo', ord: function (c) { return c.comentario; } },
    { id: 'motivacao', rot: 'Motivação do comentário', sub: 'Acompanhamento', cls: 'c-longo', ord: function (c) { return c.motivacao; } },
    { id: 'motivoNota', rot: 'Motivo da nota', sub: 'Complemento do CS', cls: 'c-longo c-longo--largo', ord: function (c) { return c.motivoNota; } },
    { id: 'jira', rot: 'Jira', sub: 'Card · status · causa raiz', cls: 'c-jira', ord: function (c) { return c.jira.length ? c.jira[0].chave : null; } },
    { id: 'relacao', rot: 'Relação com a nota', cls: 'c-rel', ord: function (c) { return c.relacao; } },
    { id: 'motivoFinal', rot: 'Motivo final', sub: 'NPS × Jira × SenseData', cls: 'c-longo c-longo--largo', ord: function (c) { return c.motivoFinal; } },
    { id: 'categoria', rot: 'Categoria', cls: 'c-cat', ord: function (c) { return c.categoria || c.sugerida; } },
    { id: 'motivoSense', rot: 'Motivo (SenseData)', sub: 'Agente × tag do CS', cls: 'c-mot', ord: function (c) { return c.motivoSense || c.tagCS; } },
    { id: 'acao', rot: 'Ação', sub: 'Próximo passo', cls: 'c-longo', ord: function (c) { return c.acao; } },
    { id: 'inicio', rot: 'Data início', sub: 'SenseData', cls: 'c-dt', ord: function (c) { return c.inicio; } },
    { id: 'fim', rot: 'Data final', sub: 'SenseData', cls: 'c-dt', ord: function (c) { return c.fim; } },
    { id: 'status', rot: 'Status SenseData', cls: 'c-st', ord: function (c) {
      if (c.naoAplica) return null; var i = STATUS.map(function (s) { return s.v; }).indexOf(c.status || '__sem'); return c.status ? (i < 0 ? 9 : i) : 8; } }
  ];
  var COL_POR_ID = {};
  COLS.forEach(function (c) { COL_POR_ID[c.id] = c; });

  function ordenar(lista) {
    var col = COL_POR_ID[S.ordem.col] || COL_POR_ID.data;
    var dir = S.ordem.dir === 'asc' ? 1 : -1;
    lista.sort(function (a, b) {
      var va = col.ord(a), vb = col.ord(b);
      var na = va == null || va === '', nb = vb == null || vb === '';
      if (na && nb) return 0;
      if (na) return 1;   // vazios sempre no fim
      if (nb) return -1;
      var r = (typeof va === 'number' && typeof vb === 'number') ? va - vb
        : String(va).localeCompare(String(vb), 'pt-BR', { sensitivity: 'base', numeric: true });
      if (r === 0 && col.id !== 'data') r = (a.data || '').localeCompare(b.data || '') * -1;
      return r * dir;
    });
  }

  function renderCabecalho() {
    var html = '<tr>';
    COLS.forEach(function (c) {
      var ativo = S.ordem.col === c.id;
      var sort = ativo ? (S.ordem.dir === 'asc' ? 'ascending' : 'descending') : null;
      var ic = ativo ? (S.ordem.dir === 'asc' ? 'chevron-up' : 'chevron-down') : 'sort-vertical-01';
      html += '<th scope="col" class="' + c.cls + '"' + (sort ? ' aria-sort="' + sort + '"' : '') + '>' +
        '<button type="button" class="th-btn" data-col="' + c.id + '">' + esc(c.rot) + icone(ic) +
        '<span class="sr-only">' + (ativo ? (S.ordem.dir === 'asc' ? ', ordem crescente' : ', ordem decrescente') : ', ordenar') + '</span></button>' +
        (c.sub ? '<span class="th-sub">' + esc(c.sub) + '</span>' : '') + '</th>';
    });
    $('tabela-cab').innerHTML = html + '</tr>';
  }

  function txtLongo(t, extra) {
    if (!t && !extra) return vazioCelula();
    var corpo = esc(t || '') + (extra || '');
    if ((t || '').length + (extra ? 60 : 0) <= TXT_CORTE) return '<div class="txt">' + corpo + '</div>';
    return '<div class="txt txt--corte">' + corpo + '</div>' +
      '<button type="button" class="ver-mais" aria-expanded="false">Ver mais</button>';
  }

  function celJira(c) {
    if (c.semCritica) return '<span class="muted" title="Promotor sem crítica: não há o que relacionar com o Jira">Não se aplica</span>';
    if (!c.jira.length) return '<span class="muted">Sem card</span>';
    // Card do cliente que o diagnóstico disse não ter relação com a nota: não aparece como se explicasse a resposta
    if (c.relacao === 'Não tem relação') {
      return '<span class="muted" title="Cards do cliente que o diagnóstico considerou sem relação com a nota. Clique no nome do cliente para ver.">' +
        esc(plural(c.jira.length, 'card do cliente', 'cards do cliente')) + ', sem relação com a nota</span>';
    }
    var html = '<ul class="jira-lista">';
    c.jira.forEach(function (j) {
      var link = /^[A-Z][A-Z0-9]+-\d+$/.test(j.chave)
        ? '<a class="jira-link" href="' + esc(JIRA_BASE + j.chave) + '" target="_blank" rel="noopener noreferrer">' + esc(j.chave) + icone('link-external') +
          '<span class="sr-only"> (abre no Jira em nova aba)</span></a>'
        : '<span class="jira-link">' + esc(j.chave) + '</span>';
      var st = j.status ? badge(j.status, tomJira(j.status), { shape: 'tag' }) : '<span class="jira-meta">sem status</span>';
      var meta = [];
      if (j.responsavel) meta.push(esc(j.responsavel));
      if (j.atualizado) meta.push('atualizado ' + fmtData(j.atualizado));
      var tk = '';
      if (j.tickets != null) {
        tk = '<span class="jira-meta' + (j.tickets >= LIMITE_TICKETS_ALTO ? ' jira-tickets--alto' : '') + '">' +
          plural(j.tickets, 'ticket associado', 'tickets associados') + '</span>';
      }
      html += '<li class="jira-item">' + link + st + (meta.length ? '<span class="jira-meta">' + meta.join(' · ') + '</span>' : '') + tk + '</li>';
    });
    html += '</ul>';
    if (c.causa) html += '<div class="causa">' + badge('Causa raiz: ' + c.causa, CAUSA_TOM[c.causa] || 'neutral', { shape: 'tag' }) + '</div>';
    return html;
  }

  function tomJira(s) {
    var t = normTxt(s);
    if (/cancel/.test(t)) return 'neutral';
    if (/conclu|resolv|fechad|done|feito|entregue/.test(t)) return 'success';
    if (/andamento|progress|analise|desenvolv|revis|review|teste|homolog/.test(t)) return 'accent';
    return 'warning';
  }

  function celCliente(c) {
    var meta = []; // [texto, title, classe]
    if (c.tipo) meta.push([c.tipo, 'Tipo de cliente', '']);
    if (c.cs) meta.push(['CS ' + c.cs, 'CS responsável', '']);
    var orig = c.origem === 'agente' ? 'Agente' : (c.origem === 'migracao' ? 'Painel antigo' : null);
    if (orig) {
      var t = orig === 'Agente' ? 'Diagnóstico feito pelo agente de IA' : 'Diagnóstico feito à mão no painel antigo (antes do agente); não tem tipo, CS, respondente nem link do Slack';
      if (c.fontes.length) t += ' · fontes: ' + c.fontes.join(', ');
      meta.push([orig, t, '']);
    }
    if (c.confianca != null) {
      var baixa = c.confianca < LIMITE_CONFIANCA;
      meta.push(['confiança ' + Math.round(c.confianca * 100) + '%',
        'Confiança do diagnóstico' + (baixa ? ' — abaixo de 70%, confira a evidência' : ''), baixa ? 'conf-baixa' : '']);
    }
    var metaHTML = meta.map(function (m, i) {
      return '<span class="' + (i ? 'sep ' : '') + m[2] + '" title="' + esc(m[1]) + '">' + esc(m[0]) + '</span>';
    }).join('');
    var aberto = !!(S.abertos && S.abertos[c.id]);
    return '<button type="button" class="cli-nome cli-btn" data-det="' + esc(c.id) + '" aria-expanded="' + (aberto ? 'true' : 'false') + '" aria-controls="det-' + esc(c.id) + '"' +
      ' title="Ver detalhes da tratativa">' + icone(aberto ? 'chevron-up' : 'chevron-down') + '<span>' + (c.cliente ? esc(c.cliente) : 'Cliente sem nome') + '</span></button>' +
      (metaHTML ? '<div class="cli-meta">' + metaHTML + '</div>' : '');
  }

  function celComentario(c) {
    var slack = c.slack
      ? '<a class="jira-link" href="' + esc(c.slack) + '" target="_blank" rel="noopener noreferrer">' + icone('message-chat-01') + 'Ver no Slack<span class="sr-only"> (abre em nova aba)</span></a>'
      : '';
    return txtLongo(c.comentario) + (slack ? '<div class="evidencia">' + slack + '</div>' : '');
  }

  function celCategoria(c) {
    if (c.categoria) return badge(c.categoria, 'neutral', { shape: 'tag' });
    if (c.semCritica) return '<span class="muted" title="Promotor sem crítica: não há causa a classificar">Elogio · sem causa</span>';
    if (c.sugerida) {
      return '<span>' + esc(c.sugerida) + '</span> ' +
        badge('sugerida', 'warning', { variant: 'outline', title: 'Sugerida pelo agente — aguarda aprovação humana' });
    }
    return vazioCelula();
  }

  function celMotivo(c) {
    if (!c.motivoSense && !c.tagCS && !c.sugerida) return vazioCelula();
    var h = '<div class="mot">';
    if (c.motivoSense) h += '<div class="mot__lin"><span class="mot__rot">Motivo (SenseData)</span>' + badge(c.motivoSense, 'neutral', { shape: 'tag', title: 'Motivo escolhido pelo agente' }) + '</div>';
    else if (c.sugerida && c.categoria) h += '<div class="mot__lin"><span class="mot__rot">Motivo sugerido</span><span>' + esc(c.sugerida) + '</span> ' + badge('sugerido', 'warning', { variant: 'outline', title: 'Nenhum motivo da lista serviu: o agente sugeriu este. Aguarda aprovação na aba motivos (e cadastro no SenseData)' }) + '</div>';
    if (c.tagCS) h += '<div class="mot__lin"><span class="mot__rot">Tag do CS</span><span class="mot__tag">' + esc(c.tagCS.split('|').map(function (t) { return t.trim(); }).filter(Boolean).join(', ')) + '</span></div>';
    if (c.concorda === true) {
      h += '<span class="conc conc--sim" title="O motivo do agente bate com a tag do CS">' + icone('check-circle') + 'concorda</span>';
    } else if (c.concorda === false) {
      h += '<span class="conc conc--nao" title="O motivo do agente é diferente da tag do CS. Veja a evidência: o agente pode ter apurado outra causa">' + icone('alert-circle') + 'diverge</span>';
    }
    return h + '</div>';
  }

  function celStatus(c) {
    if (c.naoAplica) return '<span class="muted" title="Promotor: não tem tratativa do CS no SenseData">Não se aplica</span>';
    if (!c.status) return '<span class="muted">Sem atividade</span>';
    var s = STATUS.filter(function (x) { return x.v === c.status; })[0];
    return badge(c.status, s ? s.tom : 'neutral');
  }

  function linhaHTML(c) {
    var nota = c.nota != null
      ? '<span class="arrow-badge nota-badge" data-tone="' + (CAT_TOM[c.cat] || 'neutral') + '" data-size="sm" data-shape="pill" data-variant="soft" title="' +
        esc(CAT_ROTULO[c.cat] || '') + '">' + c.nota + '<span class="sr-only"> (' + esc(CAT_ROTULO[c.cat] || '') + ')</span></span>'
      : vazioCelula();
    var evid = c.evidencia ? '<span class="evidencia"><b>Evidência:</b> ' + esc(c.evidencia) + '</span>' : '';
    var rel = c.relacao === 'Tem relação' ? badge(c.relacao, 'accent', { shape: 'tag' })
      : (c.relacao ? badge(c.relacao, 'neutral', { shape: 'tag' }) : (c.semCritica ? naoAplica() : vazioCelula()));
    return '<tr class="cat-' + esc(c.cat) + (S.abertos && S.abertos[c.id] ? ' is-aberta' : '') + '" data-id="' + esc(c.id) + '">' +
      '<td class="c-cod num">' + (c.codigo ? esc(c.codigo) : vazioCelula()) + '</td>' +
      '<td class="c-cli">' + celCliente(c) + '</td>' +
      '<td class="c-plano">' + (c.plano ? esc(c.plano) : vazioCelula()) + '</td>' +
      '<td class="c-mrr num">' + (c.mrr != null ? fmtMoeda(c.mrr, true)
        : (c.recorrente === false ? '<span class="muted" title="Plano Lite/Starter: valor não recorrente">Não recorrente</span>' : vazioCelula())) + '</td>' +
      '<td class="c-nota">' + nota + '</td>' +
      '<td class="c-data num">' + (c.data ? fmtData(c.data) : vazioCelula()) + '</td>' +
      '<td class="c-longo">' + celComentario(c) + '</td>' +
      '<td class="c-longo">' + txtLongo(c.motivacao) + '</td>' +
      '<td class="c-longo c-longo--largo">' + txtLongo(c.motivoNota) + '</td>' +
      '<td class="c-jira">' + celJira(c) + '</td>' +
      '<td class="c-rel">' + rel + '</td>' +
      '<td class="c-longo c-longo--largo">' + txtLongo(c.motivoFinal, evid) + '</td>' +
      '<td class="c-cat">' + celCategoria(c) + '</td>' +
      '<td class="c-mot">' + celMotivo(c) + '</td>' +
      '<td class="c-longo">' + txtLongo(c.acao) + '</td>' +
      '<td class="c-dt num">' + (c.inicio ? fmtData(c.inicio) : (c.naoAplica ? naoAplica() : vazioCelula())) + '</td>' +
      '<td class="c-dt num">' + (c.fim ? fmtData(c.fim) : (c.naoAplica ? naoAplica() : vazioCelula())) + '</td>' +
      '<td class="c-st">' + celStatus(c) + '</td>' +
      '</tr>';
  }

  /* ---------- Linha expansível: detalhes da tratativa ---------- */

  /** Lê o sense_bloco (texto montado pelo WF2) em playbooks + atividades. Linha fora do formato vira texto solto. */
  function lerBlocoSense(txt) {
    var pbs = [], soltas = [], atual = null;
    String(txt || '').split('\n').forEach(function (l) {
      var s = l.trim();
      if (!s) return;
      var m = /^(\(anterior à resposta\)\s*)?Playbook\s+"(.*?)"\s+\((.*?),\s*id\s+([^)]+)\)\s+·\s+criado\s+(\S+)\s+·\s+status\s+(.*?)\s+·\s+resp\.\s+(.*?)\s+·\s+anotação:\s+"([\s\S]*)"$/.exec(s);
      if (m) {
        atual = { anterior: !!m[1], titulo: m[2], tipo: m[3], id: m[4], criado: dataISO(m[5]), status: m[6], resp: m[7], anotacao: str(m[8]), ativ: [] };
        pbs.push(atual);
        return;
      }
      var a = /^-\s*\[([^\]]*)\]\s+"(.*?)"\s+·\s+(.*?)\s+·\s+(.*?)\s+·\s+tags:\s+(.*?)\s+·\s+resp\.\s+(.*?)\s+·\s+concluída em\s+(.*?)\s+·\s+anotação:\s+"([\s\S]*)"$/.exec(s);
      if (a && atual) {
        atual.ativ.push({ data: dataISO(a[1]), titulo: a[2], tipo: str(a[3]), status: str(a[4]), tags: str(a[5]), resp: str(a[6]), concluida: dataISO(a[7]), anotacao: str(a[8]) });
        return;
      }
      soltas.push(s);
    });
    return { pbs: pbs, soltas: soltas };
  }

  function tomStatusSense(s) {
    var t = normTxt(s);
    if (/conclu/.test(t)) return 'success';
    if (/andamento|iniciad/.test(t)) return 'accent';
    if (/cancel/.test(t)) return 'neutral';
    return 'warning';
  }

  function detItem(rot, valor, html) {
    if (!html && !str(valor)) return '';
    return '<div class="det__item"><dt>' + esc(rot) + '</dt><dd>' + (html || esc(valor)) + '</dd></div>';
  }

  function detTratativa(c) {
    if (c.naoAplica) return '<p class="det__vazio">Promotor: não tem tratativa do CS no SenseData.</p>';
    var cab = '<dl class="det__lista">' +
      detItem('Status', null, c.status ? badge(c.status, tomStatusSense(c.status)) : '<span class="muted">Sem atividade</span>') +
      detItem('Início', c.inicio ? fmtData(c.inicio, true) : null) +
      detItem('Final', c.fim ? fmtData(c.fim, true) : null) +
      detItem('Playbook', c.playbookId) +
      detItem('Tag do CS (motivo da nota)', c.tagCS ? c.tagCS.split('|').map(function (t) { return t.trim(); }).filter(Boolean).join(', ') : null) +
      '</dl>';
    if (!c.senseBloco) {
      var msg = c.origem === 'migracao' && !c.status
        ? 'Caso do painel antigo: as atividades do SenseData não foram trazidas.'
        : (c.status ? 'As atividades ainda não foram lidas do SenseData (o WF2 grava o detalhe na próxima rodada).' : 'Nenhum playbook NPS no SenseData para este caso.');
      return cab + '<p class="det__vazio">' + esc(msg) + '</p>';
    }
    var b = lerBlocoSense(c.senseBloco);
    var html = '';
    b.pbs.forEach(function (p) {
      html += '<div class="pb">' +
        '<div class="pb__cab"><b>' + esc(p.titulo) + '</b>' + badge(p.status, tomStatusSense(p.status)) +
        '<span class="pb__meta">' + esc([p.tipo, 'id ' + p.id, p.criado ? 'criado ' + fmtData(p.criado, true) : null, p.resp && p.resp !== '—' ? 'resp. ' + p.resp : null].filter(Boolean).join(' · ')) +
        (p.anterior ? ' · <span title="Playbook criado antes da resposta da pesquisa">anterior à resposta</span>' : '') + '</span></div>' +
        (p.anotacao && p.anotacao !== '—' ? '<p class="pb__nota">' + esc(p.anotacao) + '</p>' : '');
      if (p.ativ.length) {
        html += '<ol class="ativ">';
        p.ativ.forEach(function (a) {
          var meta = [a.tipo, a.resp && a.resp !== '—' ? 'resp. ' + a.resp : null, a.concluida ? 'concluída em ' + fmtData(a.concluida, true) : null].filter(function (x) { return x && x !== '—'; });
          html += '<li class="ativ__item"><div class="ativ__cab"><span class="ativ__data num">' + (a.data ? fmtData(a.data) : '—') + '</span>' +
            '<b>' + esc(a.titulo) + '</b>' + (a.status && a.status !== '—' ? badge(a.status, tomStatusSense(a.status), { shape: 'tag' }) : '') + '</div>' +
            (meta.length ? '<div class="ativ__meta">' + esc(meta.join(' · ')) + '</div>' : '') +
            (a.tags && a.tags !== '—' ? '<div class="ativ__meta">Tags: ' + esc(a.tags) + '</div>' : '') +
            (a.anotacao && a.anotacao !== '—' ? '<p class="ativ__nota">' + esc(a.anotacao) + '</p>' : '<p class="ativ__nota muted">Sem anotação.</p>') +
            '</li>';
        });
        html += '</ol>';
      }
      html += '</div>';
    });
    if (b.soltas.length) html += '<p class="det__solto">' + esc(b.soltas.join('\n')) + '</p>';
    return cab + html;
  }

  function detDiagnostico(c) {
    var conc = c.concorda === true ? ' <span class="conc conc--sim">' + icone('check-circle') + 'concorda com o CS</span>'
      : (c.concorda === false ? ' <span class="conc conc--nao">' + icone('alert-circle') + 'diverge do CS</span>' : '');
    var cat = c.categoria ? esc(c.categoria) : (c.sugerida ? esc(c.sugerida) + ' <span class="muted">(sugerida, aguarda aprovação)</span>' : null);
    var proc = [];
    if (c.origem) proc.push(c.origem === 'agente' ? 'Agente de IA' : (c.origem === 'migracao' ? 'Painel antigo (feito à mão)' : c.origem));
    if (c.etapa) proc.push('parou na etapa ' + c.etapa);
    if (c.rodada) proc.push('rodada ' + c.rodada);
    if (c.provisorio) proc.push('provisório (fontes esgotadas)');
    if (fmtDataHora(c.processadoEm)) proc.push('em ' + fmtDataHora(c.processadoEm));
    if (c.semCritica && !c.motivoFinal) return '<p class="det__vazio">Promotor sem crítica: não vai ao agente, não há causa a diagnosticar.</p>';
    return '<dl class="det__lista det__lista--txt">' +
      detItem('Motivação do comentário', c.motivacao) +
      detItem('Motivo da nota (CS)', c.motivoNota) +
      detItem('Motivo final', c.motivoFinal) +
      detItem('Causa raiz', c.causa) +
      detItem('Categoria', null, cat) +
      detItem('Motivo (SenseData)', null, c.motivoSense ? esc(c.motivoSense) + conc : (c.sugerida && c.categoria ? esc(c.sugerida) + ' <span class="muted">(motivo sugerido, aguarda aprovação)</span>' : null)) +
      detItem('Ação', c.acao) +
      detItem('Evidência', c.evidencia) +
      detItem('Fontes usadas', c.fontes.length ? c.fontes.join(', ') : null) +
      detItem('Confiança', c.confianca != null ? Math.round(c.confianca * 100) + '%' : null) +
      detItem('Diagnóstico', proc.length ? proc.join(' · ') : null) +
      '</dl>';
  }

  function detJira(c) {
    if (!c.jira.length) return '<p class="det__vazio">Nenhum card no Jira.</p>';
    var aviso = c.semCritica ? '<p class="det__vazio">Cards do cliente; promotor sem crítica não tem relação a avaliar.</p>'
      : (c.relacao === 'Não tem relação' ? '<p class="det__vazio">Cards do cliente que o diagnóstico considerou sem relação com a nota.</p>' : '');
    return aviso + '<ul class="det__cards">' + c.jira.map(function (j) {
      var link = /^[A-Z][A-Z0-9]+-\d+$/.test(j.chave)
        ? '<a class="jira-link" href="' + esc(JIRA_BASE + j.chave) + '" target="_blank" rel="noopener noreferrer">' + esc(j.chave) + icone('link-external') + '<span class="sr-only"> (abre no Jira em nova aba)</span></a>'
        : '<span class="jira-link">' + esc(j.chave) + '</span>';
      var meta = [j.responsavel, j.atualizado ? 'atualizado ' + fmtData(j.atualizado, true) : null, j.resolucao ? 'resolução ' + j.resolucao : null,
        j.tickets != null ? plural(j.tickets, 'ticket associado', 'tickets associados') : null].filter(Boolean);
      return '<li>' + link + (j.status ? badge(j.status, tomJira(j.status), { shape: 'tag' }) : '') +
        (c.jiraPrincipal && c.jiraPrincipal.toUpperCase() === j.chave ? badge('principal', 'accent', { variant: 'outline', title: 'Card que sustenta o diagnóstico' }) : '') +
        (j.resumo ? '<div>' + esc(j.resumo) + '</div>' : '') +
        (meta.length ? '<div class="ativ__meta">' + esc(meta.join(' · ')) + '</div>' : '') + '</li>';
    }).join('') + '</ul>';
  }

  function detMovidesk(c) {
    var d = S.dados || {};
    var lista = (d.movidesk_tickets && c.codigo && d.movidesk_tickets[c.codigo]) || [];
    var total = d.movidesk && c.codigo ? num(d.movidesk[c.codigo]) : null;
    if (!lista.length) return '<p class="det__vazio">Nenhum ticket do cliente na janela consultada.</p>';
    return (total && total > lista.length ? '<p class="ativ__meta">Mostrando os ' + fmtInt(lista.length) + ' mais recentes de ' + plural(total, 'ticket', 'tickets') + '</p>' : '') +
      '<ul class="det__cards">' + lista.map(function (t) {
        var id = t.link ? '<a class="jira-link" href="' + esc(t.link) + '" target="_blank" rel="noopener noreferrer">#' + esc(t.ticket) + icone('link-external') + '<span class="sr-only"> (abre no Movidesk)</span></a>' : '<b>#' + esc(t.ticket) + '</b>';
        var meta = [t.data ? fmtData(t.data, true) : null, t.servico, t.responsavel].filter(Boolean);
        return '<li>' + id + (t.status ? badge(t.status, 'neutral', { shape: 'tag' }) : '') + (t.assunto ? '<div>' + esc(t.assunto) + '</div>' : '') +
          (meta.length ? '<div class="ativ__meta">' + esc(meta.join(' · ')) + '</div>' : '') +
          (t.resumo ? '<p class="ativ__nota">' + esc(t.resumo) + '</p>' : '') + '</li>';
      }).join('') + '</ul>';
  }

  function detalheHTML(c) {
    var slack = c.slack ? '<a class="jira-link" href="' + esc(c.slack) + '" target="_blank" rel="noopener noreferrer">' + icone('message-chat-01') + 'Ver no Slack<span class="sr-only"> (abre em nova aba)</span></a>' : null;
    var resposta = '<dl class="det__lista">' +
      detItem('Nota', c.nota != null ? c.nota + ' · ' + (CAT_ROTULO[c.cat] || '') : null) +
      detItem('Data', c.data ? fmtData(c.data, true) : null) +
      detItem('Respondente', c.respondente) +
      detItem('Origem da resposta', c.origemResp) +
      detItem('Tipo de cliente', c.tipo) +
      detItem('CS responsável', c.cs) +
      detItem('LT', c.lt) +
      detItem('Thread no Slack', null, (c.threadQtd != null ? esc(plural(c.threadQtd, 'resposta', 'respostas')) + ' ' : '') + (slack || '')) +
      '</dl>' + (c.comentario ? '<p class="det__citacao">“' + esc(c.comentario) + '”</p>' : '<p class="det__vazio">Sem comentário.</p>');
    function sec(t, corpo, cls) { return '<section class="det__sec ' + (cls || '') + '"><h3 class="det__tit">' + esc(t) + '</h3>' + corpo + '</section>'; }
    return '<tr class="det-linha" id="det-' + esc(c.id) + '"><td colspan="' + COLS.length + '"><div class="det">' +
      sec('Resposta', resposta) +
      sec('Tratativa do CS · SenseData', detTratativa(c), 'det__sec--largo') +
      sec('Diagnóstico', detDiagnostico(c), 'det__sec--largo') +
      sec('Jira', detJira(c)) +
      sec('Movidesk', detMovidesk(c)) +
      '</div></td></tr>';
  }

  function alternarDetalhe(btn) {
    var id = btn.getAttribute('data-det');
    var tr = btn.closest('tr');
    var c = S.filtrados.filter(function (x) { return x.id === id; })[0];
    if (!c || !tr) return;
    var aberto = !S.abertos[id];
    if (aberto) S.abertos[id] = true; else delete S.abertos[id];
    var prox = tr.nextElementSibling;
    if (prox && prox.classList.contains('det-linha')) prox.remove();
    if (aberto) tr.insertAdjacentHTML('afterend', detalheHTML(c));
    btn.setAttribute('aria-expanded', aberto ? 'true' : 'false');
    btn.querySelector('use').setAttribute('href', aberto ? '#i-chevron-up' : '#i-chevron-down');
    tr.classList.toggle('is-aberta', aberto);
  }

  function renderTabela() {
    renderCabecalho();
    var L = casosTabela();
    var ban = $('rm-ativo');
    if (S.rmSel) {
      ban.innerHTML = badge('Filtro do resumo', 'neutral', { variant: 'soft' }) +
        '<span class="rm-ativo__txt">Mostrando só o motivo: <strong>' + esc(nomeMotivoSel()) + '</strong> (' + plural(L.length, 'caso', 'casos') + ')</span>' +
        '<button type="button" class="arrow-btn" id="rm-ativo-limpar" data-variant="secondary" data-tone="neutral" data-size="sm" aria-label="Limpar o filtro de motivo e mostrar todos os casos">' + icone('x-01') + 'Limpar</button>';
    } else {
      ban.innerHTML = '';
    }
    ban.hidden = !S.rmSel;
    $('tabela-corpo').innerHTML = L.map(function (c) {
      return linhaHTML(c) + (S.abertos && S.abertos[c.id] ? detalheHTML(c) : '');
    }).join('');
    $('tabela-vazia').hidden = L.length > 0;
    $('tabela-scroll').hidden = L.length === 0;
    sincronizarLargura();
  }

  /* ---------- Rolagem superior sincronizada ---------- */
  var rolando = false;
  function sincronizarLargura() {
    var sc = $('tabela-scroll'), top = $('top-scroll');
    $('top-scroll-inner').style.width = sc.scrollWidth + 'px';
    document.documentElement.style.setProperty('--pn-det-w', sc.clientWidth + 'px'); // largura visível para a linha de detalhes
    var sobra = sc.scrollWidth > sc.clientWidth + 1 && !sc.hidden;
    top.classList.toggle('is-sem-overflow', !sobra);
    if (sobra) top.scrollLeft = sc.scrollLeft;
  }

  function ligarRolagem() {
    var sc = $('tabela-scroll'), top = $('top-scroll');
    top.addEventListener('scroll', function () { if (rolando) { rolando = false; return; } rolando = true; sc.scrollLeft = top.scrollLeft; });
    sc.addEventListener('scroll', function () { if (rolando) { rolando = false; return; } rolando = true; top.scrollLeft = sc.scrollLeft; });
    if (window.ResizeObserver) {
      new ResizeObserver(sincronizarLargura).observe($('tabela'));
      new ResizeObserver(sincronizarLargura).observe(sc);
    } else {
      window.addEventListener('resize', sincronizarLargura);
    }
  }

  /* ------------------------------------------------------------------
     Seção 2 — Dúvidas dos clientes no Disputar (Movidesk)
     Formato aceito (provisório, a fechar no contrato):
       disputar: { tickets: [ { data, assunto, codigo, cliente, resumo, ticket, status, link } ] }
       ou diretamente a lista de tickets.
     ------------------------------------------------------------------ */
  function normTicket(t) {
    if (!t || typeof t !== 'object') return null;
    return {
      data: dataISO(t.data || t.data_abertura || t.criado_em || t.createdDate),
      assunto: str(t.assunto || t.subject) || 'Sem assunto',
      codigo: str(t.codigo),
      cliente: str(t.cliente || t.organizacao),
      resumo: str(t.resumo || t.descricao),
      ticket: str(t.ticket || t.protocolo || t.id),
      status: str(t.status),
      link: urlSegura(t.link || t.url)
    };
  }

  function renderDisputar() {
    var box = $('disputar');
    var d = S.dados ? S.dados.disputar : null;
    var lista = d == null ? null : (Array.isArray(d) ? d : (Array.isArray(d.tickets) ? d.tickets : (Array.isArray(d.itens) ? d.itens : null)));
    if (d == null) {
      box.innerHTML = '<div class="painel"><div class="vazio">' + icone('inbox-01', 'ic--lg') +
        '<p class="vazio__titulo">A fonte do Movidesk ainda não está conectada.</p>' +
        '<p>Quando o n8n passar a ler os tickets abertos pela organização de cada cliente no Movidesk, esta seção mostra as dúvidas sobre o Disputar ' +
        '(campo Assunto, ex.: “3.2.19 Adicionar licitação”) com totais, ranking por assunto e a lista de tickets — respeitando o período selecionado no topo.</p></div></div>';
      return;
    }
    if (!lista) {
      box.innerHTML = '<div class="painel"><div class="vazio">' + icone('alert-circle', 'ic--lg') +
        '<p class="vazio__titulo">Os dados do Movidesk chegaram em formato inesperado.</p><p>Esperado: uma lista de tickets em “disputar.tickets”.</p></div></div>';
      return;
    }
    var todos = lista.map(normTicket).filter(Boolean);
    var T = todos.filter(function (t) {
      if (S.f.de && (!t.data || t.data < S.f.de)) return false;
      if (S.f.ate && (!t.data || t.data > S.f.ate)) return false;
      return true;
    }).sort(function (a, b) { return (b.data || '').localeCompare(a.data || ''); });

    if (!T.length) {
      box.innerHTML = '<div class="painel"><div class="vazio">' + icone('inbox-01', 'ic--lg') +
        '<p class="vazio__titulo">Sem dúvidas registradas no período.</p><p>' + plural(todos.length, 'ticket carregado', 'tickets carregados') + ' no total. Amplie o período para ver mais.</p></div></div>';
      return;
    }
    var porAssunto = contar(T, function (t) { return t.assunto; });
    var assuntos = Object.keys(porAssunto).sort(function (a, b) { return porAssunto[b] - porAssunto[a] || a.localeCompare(b, 'pt-BR'); });
    var clientes = {};
    T.forEach(function (t) { clientes[t.codigo || t.cliente || '?'] = true; });
    var top = assuntos[0];
    var max = porAssunto[top];

    var kpis = '<div class="kpis">' +
      kpiHTML('Dúvidas no período', fmtInt(T.length), plural(todos.length, 'ticket carregado', 'tickets carregados'), true) +
      kpiHTML('Assuntos distintos', fmtInt(assuntos.length), 'campo Assunto do Movidesk') +
      kpiHTML('Clientes com dúvidas', fmtInt(Object.keys(clientes).length), 'organizações distintas') +
      kpiHTML('Assunto mais frequente', fmtInt(max), top) +
      '</div>';

    var ranking = '<div class="painel"><h3 class="painel__titulo">Dúvidas por assunto</h3><p class="painel__sub">Os 12 assuntos mais frequentes no período.</p><div class="ranking">';
    assuntos.slice(0, 12).forEach(function (a) {
      var q = porAssunto[a];
      ranking += '<div class="ranking__linha"><span class="ranking__nome" title="' + esc(a) + '">' + esc(a) + '</span>' +
        '<span class="ranking__trilha" aria-hidden="true"><span style="width:' + Math.max(2, q / max * 100).toFixed(1) + '%"></span></span>' +
        '<span class="ranking__val">' + fmtInt(q) + ' <small>' + fmtPct(q / T.length) + '</small></span></div>';
    });
    ranking += '</div></div>';

    var vis = T.slice(0, S.dvLimite);
    var linhas = vis.map(function (t) {
      var tk = t.ticket ? (t.link ? '<a href="' + esc(t.link) + '" target="_blank" rel="noopener noreferrer">' + esc(t.ticket) + '</a>' : esc(t.ticket)) : vazioCelula();
      return '<tr><td class="c-data num">' + (t.data ? fmtData(t.data) : vazioCelula()) + '</td>' +
        '<td class="c-cli"><div class="cli-nome">' + esc(t.cliente || '—') + '</div>' + (t.codigo ? '<div class="cli-meta">Nº ' + esc(t.codigo) + '</div>' : '') + '</td>' +
        '<td class="c-cat">' + esc(t.assunto) + '</td>' +
        '<td class="c-longo">' + txtLongo(t.resumo) + '</td>' +
        '<td class="c-st">' + (t.status ? badge(t.status, 'neutral', { shape: 'tag' }) : vazioCelula()) + '</td>' +
        '<td class="c-dt num">' + tk + '</td></tr>';
    }).join('');
    var resto = T.length - vis.length;
    var tabela = '<div class="painel"><h3 class="painel__titulo">Tickets do período</h3><p class="painel__sub">' + plural(T.length, 'ticket', 'tickets') + ', do mais recente ao mais antigo.</p>' +
      '<div class="dv-tabela-wrap"><table class="tabela dv-tabela"><thead><tr>' +
      '<th scope="col" class="c-data">Data</th><th scope="col">Cliente</th><th scope="col">Assunto</th><th scope="col" class="c-longo">Resumo</th><th scope="col">Status</th><th scope="col">Ticket</th>' +
      '</tr></thead><tbody>' + linhas + '</tbody></table></div>' +
      (resto > 0 ? '<button type="button" class="arrow-btn mais-linhas" id="dv-mais" data-variant="secondary" data-tone="accent" data-size="sm">Mostrar mais (' + fmtInt(resto) + ' restantes)</button>' : '') +
      '</div>';

    box.innerHTML = '<div class="dv-grid">' + kpis + ranking + tabela + '</div>';
    var mais = $('dv-mais');
    if (mais) mais.addEventListener('click', function () { S.dvLimite += 50; renderDisputar(); });
  }

  function kpiHTML(rot, valor, sub, hero) {
    return '<div class="kpi' + (hero ? ' kpi--hero' : '') + '"><span class="kpi__rot">' + esc(rot) + '</span><span class="kpi__valor">' + esc(valor) +
      '</span><span class="kpi__sub">' + esc(sub || '') + '</span></div>';
  }

  /* ------------------------------------------------------------------
     Legenda
     ------------------------------------------------------------------ */
  function preencherLegenda() {
    var d = S.dados || {};
    var r = d.regras || {};
    if (str(r.planos_excluidos)) $('lg-regra-planos').textContent = 'O plano é excluído se o nome ' + str(r.planos_excluidos) + '.';
    var exc = num(r.excluidos_total);
    $('lg-excluidos').textContent = 'Esses casos não aparecem na tela nem entram nas contas' + (exc != null ? ' (' + plural(exc, 'resposta excluída', 'respostas excluídas') + ' nesta base).' : '.');
    var cats = (d.categorias || []).filter(function (k) { return k && str(k.nome); });
    $('lg-categorias').innerHTML = cats.length
      ? '<ul class="lg-cats">' + cats.map(function (k) { return '<li><b>' + esc(k.nome) + '</b>' + (str(k.descricao) ? ' — ' + esc(k.descricao) : '') + '</li>'; }).join('') + '</ul>'
      : '<p class="lg-nota">A lista de categorias ainda não foi publicada. Por enquanto, os casos aparecem como “Sem categoria”.</p>';
    var p = [];
    if (S.limites.min) p.push('Respostas de ' + fmtData(S.limites.min, true) + ' a ' + fmtData(S.limites.max, true) + ' (' + plural(S.casos.length, 'caso considerado', 'casos considerados') + ').');
    if (fmtDataHora(d.gerado_em)) p.push('Dados gerados em ' + fmtDataHora(d.gerado_em) + '.');
    if (S.demo) p.push('Modo demonstração: base de migração, sem status do Jira.');
    $('lg-asof').textContent = p.join(' ');
  }

  function ligarLegenda() {
    var dlg = $('legenda');
    var abrir = function () {
      if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
      sincLegenda();
      $('lg-fechar').focus();
    };
    var fechar = function () { if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open'); };
    $('btn-legenda').addEventListener('click', abrir);
    $('rodape-legenda').addEventListener('click', abrir);
    $('lg-fechar').addEventListener('click', fechar);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) fechar(); });
    dlg.addEventListener('keydown', function (e) { if (e.key === 'Escape' && typeof dlg.showModal !== 'function') fechar(); });
    var secs = dlg.querySelectorAll('details.lg-sec');
    function todasAbertas() { for (var i = 0; i < secs.length; i++) if (!secs[i].open) return false; return true; }
    function sincLegenda() { $('lg-alternar').textContent = todasAbertas() ? 'Recolher todas' : 'Abrir todas'; }
    $('lg-alternar').addEventListener('click', function () {
      var abre = !todasAbertas();
      Array.prototype.forEach.call(secs, function (s) { s.open = abre; });
      sincLegenda();
    });
    Array.prototype.forEach.call(secs, function (s) { s.addEventListener('toggle', sincLegenda); });
  }

  /* ------------------------------------------------------------------
     Exportar CSV e imprimir
     ------------------------------------------------------------------ */
  function csvCampo(v) {
    if (v == null) return '';
    var s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // evita fórmula em planilha
    return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function exportarCSV() {
    var cab = ['id_caso', 'codigo', 'cliente', 'plano', 'tipo_cliente', 'mrr', 'cs_responsavel', 'nota', 'data_resposta', 'cat_nps', 'comentario',
      'motivacao_comentario', 'motivo_nota', 'jira_chaves', 'jira_status', 'jira_tickets_associados', 'jira_relacao', 'causa_raiz', 'motivo_final',
      'categoria', 'categoria_sugerida', 'motivo_sense', 'tag_cs', 'concorda_cs', 'acao', 'fontes_usadas', 'evidencia', 'confianca', 'status_sense', 'data_inicio', 'data_final', 'origem', 'slack_link'];
    var dec = function (n, casas) { return n == null ? '' : n.toFixed(casas).replace('.', ','); };
    var linhas = S.filtrados.map(function (c) {
      return [c.id, c.codigo, c.cliente, c.plano, c.tipo, dec(c.mrr, 2), c.cs, c.nota, fmtData(c.data, true), c.cat, c.comentario,
        c.motivacao, c.motivoNota,
        c.jira.map(function (j) { return j.chave; }).join(' | '),
        c.jira.map(function (j) { return j.status || ''; }).join(' | '),
        c.jira.map(function (j) { return j.tickets == null ? '' : j.tickets; }).join(' | '),
        c.relacao, c.causa, c.motivoFinal, c.categoria, c.sugerida,
        c.motivoSense, c.tagCS, c.concorda === true ? 'SIM' : (c.concorda === false ? 'NÃO' : ''), c.acao, c.fontes.join(' | '), c.evidencia, dec(c.confianca, 2),
        c.status, fmtData(c.inicio, true), fmtData(c.fim, true), c.origem, c.slack].map(csvCampo).join(';');
    });
    var csv = '﻿' + cab.join(';') + '\r\n' + linhas.join('\r\n') + '\r\n';
    var d = new Date();
    var nome = 'painel-nps_diagnostico_' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '_' + pad(d.getHours()) + pad(d.getMinutes()) + '.csv';
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  function prepararImpressao() {
    var casosTab = casosTabela();
    $('impressao-resumo').textContent = 'Recorte: ' + resumoFiltro() + ' · ' + plural(S.filtrados.length, 'caso', 'casos') +
      (S.rmSel ? ' · Diagnóstico filtrado pelo motivo “' + nomeMotivoSel() + '” (' + plural(casosTab.length, 'caso', 'casos') + ')' : '') +
      ' · impresso em ' + new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  }

  /* ------------------------------------------------------------------
     Tema e medidas
     ------------------------------------------------------------------ */
  function aplicarTema(t, salvar) {
    document.documentElement.setAttribute('data-theme', t);
    var b = $('btn-tema');
    b.setAttribute('aria-label', t === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro');
    b.querySelector('use').setAttribute('href', t === 'dark' ? '#i-sun-02' : '#i-moon-01');
    if (salvar) ls('set', K_TEMA, t);
  }

  function medirFiltros() {
    var f = $('filtros');
    if (!f || f.hidden) return;
    document.documentElement.style.setProperty('--pn-filtros-h', f.offsetHeight + 'px');
  }

  /* ------------------------------------------------------------------
     Eventos
     ------------------------------------------------------------------ */
  function ligarEventos() {
    $('gate-form').addEventListener('submit', entrar);
    $('btn-sair').addEventListener('click', sair);
    $('btn-csv').addEventListener('click', exportarCSV);
    $('btn-imprimir').addEventListener('click', function () { prepararImpressao(); window.print(); });
    window.addEventListener('beforeprint', prepararImpressao);
    $('btn-recarregar').addEventListener('click', function () {
      var b = $('btn-recarregar');
      ocupado(b, true);
      carregar().then(function () { ocupado(b, false); });
    });
    $('btn-tema').addEventListener('click', function () {
      aplicarTema(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark', true);
    });

    var mudouPeriodo = function () {
      S.f.de = $('f-de').value;
      S.f.ate = $('f-ate').value;
      if (S.f.de && S.f.ate && S.f.de > S.f.ate) { var t = S.f.de; S.f.de = S.f.ate; S.f.ate = t; $('f-de').value = S.f.de; $('f-ate').value = S.f.ate; }
      $('aviso-periodo').hidden = true;
      renderTudo();
    };
    $('f-de').addEventListener('change', mudouPeriodo);
    $('f-ate').addEventListener('change', mudouPeriodo);

    $('f-meses').addEventListener('click', function (e) {
      var b = e.target.closest('.chip');
      if (!b) return;
      var r = intervaloMes(b.getAttribute('data-mes'));
      S.f.de = r.de; S.f.ate = r.ate;
      $('f-de').value = r.de; $('f-ate').value = r.ate;
      $('aviso-periodo').hidden = true;
      renderTudo();
    });

    $('f-cat').addEventListener('click', function (e) {
      var b = e.target.closest('.seg__btn');
      if (!b) return;
      var cat = b.getAttribute('data-cat');
      S.f.cat = S.f.cat === cat ? null : cat;
      renderTudo();
    });

    [['f-categoria', 'categoria'], ['f-status', 'status'], ['f-cs', 'cs'], ['f-tipo', 'tipo'], ['f-plano', 'plano'], ['f-jira', 'jira']].forEach(function (p) {
      $(p[0]).addEventListener('change', function () { S.f[p[1]] = $(p[0]).value; renderTudo(); });
    });

    var tBusca = null;
    $('f-busca').addEventListener('input', function () {
      clearTimeout(tBusca);
      tBusca = setTimeout(function () { S.f.busca = $('f-busca').value.trim(); renderTudo(); }, 200);
    });

    $('f-limpar').addEventListener('click', limpar);

    $('f-mais').addEventListener('click', function () {
      var av = $('f-avancados');
      var abre = !av.classList.contains('is-aberto');
      av.classList.toggle('is-aberto', abre);
      $('f-mais').setAttribute('aria-expanded', abre ? 'true' : 'false');
      medirFiltros();
    });

    $('k-status-leg').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-status]');
      if (!b) return;
      var v = b.getAttribute('data-status');
      S.f.status = S.f.status === v ? '' : v;
      $('f-status').value = S.f.status;
      renderTudo();
    });

    $('tabela-cab').addEventListener('click', function (e) {
      var b = e.target.closest('.th-btn');
      if (!b) return;
      var col = b.getAttribute('data-col');
      if (S.ordem.col === col) S.ordem.dir = S.ordem.dir === 'asc' ? 'desc' : 'asc';
      else { S.ordem.col = col; S.ordem.dir = (col === 'data' || col === 'mrr') ? 'desc' : 'asc'; }
      ordenar(S.filtrados);
      renderTabela();
      var nb = $('tabela-cab').querySelector('[data-col="' + col + '"]');
      if (nb) nb.focus();
    });

    $('tabela-corpo').addEventListener('click', function (e) {
      var d = e.target.closest('.cli-btn');
      if (d) { alternarDetalhe(d); return; }
      var b = e.target.closest('.ver-mais');
      if (!b) return;
      var txt = b.previousElementSibling;
      var aberto = txt.classList.toggle('is-aberto');
      b.setAttribute('aria-expanded', aberto ? 'true' : 'false');
      b.textContent = aberto ? 'Ver menos' : 'Ver mais';
    });

    $('sw-textos').addEventListener('change', function () {
      var on = $('sw-textos').checked;
      $('tabela').classList.toggle('tabela--completa', on);
      ls('set', K_TEXTOS, on ? '1' : '0');
      sincronizarLargura();
    });

    var filtros = $('filtros');
    window.addEventListener('scroll', function () {
      filtros.classList.toggle('is-flutuando', filtros.getBoundingClientRect().top <= 0 && window.scrollY > 0);
    }, { passive: true });
    window.addEventListener('resize', medirFiltros);
    var tGraf = null;
    window.addEventListener('resize', function () { clearTimeout(tGraf); tGraf = setTimeout(function () { if (S.casos.length) { renderGraficos(); ajustarKpis(); } }, 150); });
    $('gr-agrupar').addEventListener('click', function (e) {
      var b = e.target.closest('.seg__btn');
      if (!b) return;
      S.agrupar = b.getAttribute('data-agrupar') === 'semana' ? 'semana' : 'mes';
      ls('set', K_AGRUPAR, S.agrupar);
      renderGraficos();
    });
    $('rm-ordem').addEventListener('click', function (e) {
      var b = e.target.closest('.seg__btn');
      if (!b) return;
      S.rmOrdem = b.getAttribute('data-ordem') === 'mrr' ? 'mrr' : 'n';
      renderResumoMotivos();
    });
    // clique/teclado nas linhas do resumo (a tabela é redesenhada via innerHTML, então delegação)
    $('resumo-motivos').addEventListener('click', function (e) {
      var tr = e.target.closest('tr[data-rm]');
      if (!tr || !$('resumo-motivos').contains(tr)) return;
      alternarMotivo(tr.getAttribute('data-rm'), true);
    });
    $('resumo-motivos').addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
      var tr = e.target.closest('tr[data-rm]');
      if (!tr || e.target !== tr) return;
      e.preventDefault();
      alternarMotivo(tr.getAttribute('data-rm'), true);
    });
    $('rm-ativo').addEventListener('click', function (e) {
      if (!e.target.closest('#rm-ativo-limpar')) return;
      alternarMotivo(null, false);
      var h = $('t-s1');
      h.setAttribute('tabindex', '-1');
      h.focus({ preventScroll: true });
    });
    $('gr-ver-tabela').addEventListener('click', function () {
      var t = $('gr-tabela'), abre = t.hidden;
      t.hidden = !abre;
      this.setAttribute('aria-expanded', abre ? 'true' : 'false');
      this.textContent = abre ? 'Esconder tabela' : 'Ver em tabela';
    });

    ligarLegenda();
    ligarRolagem();
  }

  /* ------------------------------------------------------------------
     Início
     ------------------------------------------------------------------ */
  function iniciar() {
    aplicarTema(document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light', false);
    var textos = ls('get', K_TEXTOS) === '1';
    $('sw-textos').checked = textos;
    S.agrupar = ls('get', K_AGRUPAR) === 'semana' ? 'semana' : 'mes';
    $('tabela').classList.toggle('tabela--completa', textos);
    ligarEventos();

    var api = String(CFG.API_URL || '').trim();
    var params = new URLSearchParams(location.search);
    S.demo = !api || params.get('demo') === '1';
    lerTokenDoHash(); // sempre limpa o token do endereço

    if (S.demo) { carregar(); return; }
    S.token = S.token || ls('get', K_TOKEN);
    if (!S.token) { mostrarGate(); return; }
    carregar();
  }

  // Gancho de teste (Node): só existe quando quem testa cria window.__PAINEL_TESTE__ antes de carregar o arquivo.
  if (window.__PAINEL_TESTE__) {
    window.__PAINEL_TESTE__ = { normCaso: normCaso, normMotivo: normMotivo, concordancia: concordancia, indiceMotivos: indiceMotivos,
      rankingMotivos: rankingMotivos, renderMotivos: renderMotivos, renderTotais: renderTotais, linhaHTML: linhaHTML, detalheHTML: detalheHTML, lerBlocoSense: lerBlocoSense, exportarCSV: exportarCSV, S: S, receberDados: receberDados, renderTudo: renderTudo };
    return;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
