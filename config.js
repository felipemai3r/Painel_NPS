/*
 * Configuração do Painel NPS Geral.
 * NUNCA coloque o token aqui: ele é pedido na tela de acesso
 * (ou passado uma vez por link com #token=...).
 */
window.PAINEL_CONFIG = {
  // Webhook do n8n que devolve o JSON da seção 4 do contrato.
  // Ex.: "https://SEU-N8N/webhook/nps/dados"
  // Vazio = modo demonstração (lê dados/exemplo.json).
  API_URL: "https://effecti.app.n8n.cloud/webhook/nps/dados",

  // Arquivo usado no modo demonstração (vazio acima ou ?demo=1 na URL).
  DEMO_URL: "dados/exemplo.json",

  // Base dos links dos cards do Jira.
  JIRA_BASE: "https://effecti.atlassian.net/browse/",

  // Tempo máximo de espera pela API, em milissegundos.
  TIMEOUT_MS: 30000
};
