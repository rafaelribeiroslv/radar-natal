const express = require('express');
const cors = require('cors');
const app = express();
const PORT = process.env.PORT || 3000;

// Libera acesso para o aplicativo em qualquer origem
app.use(cors());

// Coordenadas geográficas de Natal - RN
const BOUNDS = {
    top: '-5.6950',
    bottom: '-5.9050',
    left: '-35.2950',
    right: '-35.1500'
};

// Lista de endpoints do Waze Live Map para tentar contornar bloqueios de IP de datacenter (403)
const WAZE_ENDPOINTS = [
    `https://www.waze.com/live-map/api/georss?top=${BOUNDS.top}&bottom=${BOUNDS.bottom}&left=${BOUNDS.left}&right=${BOUNDS.right}&env=row&types=alerts`,
    `https://www.waze.com/row-rtserver/web/TGeoRSS?top=${BOUNDS.top}&bottom=${BOUNDS.bottom}&left=${BOUNDS.left}&right=${BOUNDS.right}&types=alerts&format=JSON`,
    `https://www.waze.com/live-map/api/georss?top=${BOUNDS.top}&bottom=${BOUNDS.bottom}&left=${BOUNDS.left}&right=${BOUNDS.right}&env=na&types=alerts`
];

// Cabeçalhos HTTP simulando navegação real no Waze
const WAZE_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Referer': 'https://www.waze.com/pt-BR/live-map',
    'Origin': 'https://www.waze.com',
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
    'Cache-Control': 'no-cache',
    'Pragma': 'no-cache'
};

/**
 * Tenta consultar os endpoints do Waze sequencialmente até obter sucesso (HTTP 200).
 * Se todos retornarem 403 ou erro de rede, lança o último erro encontrado.
 */
async function fetchWazeFromEndpoints() {
    let lastError = null;

    for (const url of WAZE_ENDPOINTS) {
        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 12000);

            const response = await fetch(url, {
                headers: WAZE_HEADERS,
                signal: controller.signal
            });

            clearTimeout(timeout);

            if (!response.ok) {
                lastError = new Error(`Status Waze: ${response.status}`);
                continue;
            }

            const rawText = await response.text();
            let parsedData;

            try {
                parsedData = JSON.parse(rawText);
            } catch (parseErr) {
                lastError = new Error('Resposta do Waze não é um JSON válido');
                continue;
            }

            // Verifica se o payload contém estrutura válida do Waze
            if (parsedData && Array.isArray(parsedData.alerts)) {
                return {
                    data: parsedData,
                    endpointUsed: url
                };
            }

            lastError = new Error('Estrutura de alertas ausente na resposta do Waze');
        } catch (err) {
            lastError = err.name === 'AbortError'
                ? new Error('Tempo limite esgotado ao consultar o Waze')
                : err;
        }
    }

    throw lastError || new Error('Falha ao consultar todos os endpoints do Waze');
}

// Rota inicial de verificação de saúde do servidor
app.get('/', (req, res) => {
    res.json({
        status: 'online',
        servico: 'Radar Natal RN - Waze Proxy',
        endpoint_alertas: '/api/blitz-natal'
    });
});

// Rota principal que retorna os alertas de polícia de Natal formatados
app.get('/api/blitz-natal', async (req, res) => {
    try {
        const { data, endpointUsed } = await fetchWazeFromEndpoints();
        const rawAlerts = data.alerts || [];

        // Filtra apenas alertas do tipo POLICE (Polícia / Blitz)
        const policeAlerts = rawAlerts
            .filter(item => item && item.type === 'POLICE')
            .map(item => ({
                id: item.uuid || `waze-${Math.random().toString(36).slice(2, 10)}`,
                message: 'Possível Blitz',
                street: item.street || item.nearBy || 'Via não informada no mapa',
                neighborhood: item.city || 'Natal - RN',
                timestamp: item.pubMillis || Date.now(),
                lat: item.location && typeof item.location.y === 'number' ? item.location.y : -5.7945,
                lng: item.location && typeof item.location.x === 'number' ? item.location.x : -35.2110,
                reliability: item.reliability || 5
            }));

        res.json({
            sucesso: true,
            fonte: endpointUsed,
            total_geral_waze: rawAlerts.length,
            total: policeAlerts.length,
            alertas: policeAlerts
        });
    } catch (error) {
        console.error('[Radar Natal] Erro ao buscar alertas:', error.message);
        res.status(502).json({
            sucesso: false,
            erro: error.message,
            detalhe: 'O Waze bloqueou o acesso direto a partir do IP do servidor na nuvem.'
        });
    }
});

app.listen(PORT, () => {
    console.log(`✅ Servidor Radar Natal rodando na porta ${PORT}`);
});
