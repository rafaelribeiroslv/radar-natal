const express = require('express');
const cors = require('cors');
const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());

const BOUNDS = {
    top: '-5.6950',
    bottom: '-5.9050',
    left: '-35.2950',
    right: '-35.1500'
};

const TARGET_WAZE_URL = `https://www.waze.com/live-map/api/georss?top=${BOUNDS.top}&bottom=${BOUNDS.bottom}&left=${BOUNDS.left}&right=${BOUNDS.right}&env=row&types=alerts`;

const WAZE_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Referer': 'https://www.waze.com/pt-BR/live-map',
    'Origin': 'https://www.waze.com',
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7'
};

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 15000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, { ...options, signal: controller.signal });
        clearTimeout(timer);
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }
        const text = await res.text();
        return JSON.parse(text);
    } catch (err) {
        clearTimeout(timer);
        if (err.name === 'AbortError') {
            throw new Error(`Tempo esgotado após ${Math.round(timeoutMs / 1000)}s`);
        }
        throw err;
    }
}

async function fetchWazeData() {
    let lastError = null;

    // 1. Tentativa direta do servidor Render para o Waze
    try {
        const directData = await fetchJsonWithTimeout(TARGET_WAZE_URL, { headers: WAZE_HEADERS }, 12000);
        if (directData && Array.isArray(directData.alerts)) {
            return { data: directData, source: 'waze-direct' };
        }
    } catch (err) {
        lastError = new Error(`Direto: ${err.message}`);
    }

    // 2. Tentativa via allorigins /raw
    try {
        const proxy1 = `https://api.allorigins.win/raw?url=${encodeURIComponent(TARGET_WAZE_URL)}`;
        const p1Data = await fetchJsonWithTimeout(proxy1, {
            headers: { 'User-Agent': WAZE_HEADERS['User-Agent'] }
        }, 16000);
        if (p1Data && Array.isArray(p1Data.alerts)) {
            return { data: p1Data, source: 'allorigins-raw' };
        }
    } catch (err) {
        lastError = new Error(`Proxy AllOrigins Raw: ${err.message}`);
    }

    // 3. Tentativa via allorigins /get (retorna { contents: "..." })
    try {
        const proxy2 = `https://api.allorigins.win/get?url=${encodeURIComponent(TARGET_WAZE_URL)}`;
        const wrapper = await fetchJsonWithTimeout(proxy2, {}, 16000);
        if (wrapper && typeof wrapper.contents === 'string') {
            const parsedInner = JSON.parse(wrapper.contents);
            if (parsedInner && Array.isArray(parsedInner.alerts)) {
                return { data: parsedInner, source: 'allorigins-get' };
            }
        }
    } catch (err) {
        lastError = new Error(`Proxy AllOrigins JSON: ${err.message}`);
    }

    throw lastError || new Error('Status Waze: 403');
}

app.get('/', (req, res) => {
    res.json({
        status: 'online',
        servico: 'Radar Natal RN - Waze Proxy',
        endpoint_alertas: '/api/blitz-natal'
    });
});

app.get('/api/blitz-natal', async (req, res) => {
    try {
        const { data, source } = await fetchWazeData();
        const rawAlerts = data.alerts || [];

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
            fonte: source,
            total_geral_waze: rawAlerts.length,
            total: policeAlerts.length,
            alertas: policeAlerts
        });
    } catch (error) {
        console.error('[Radar Natal] Falha geral:', error.message);
        res.status(502).json({
            sucesso: false,
            erro: error.message,
            detalhe: 'Falha ao obter resposta do Waze a partir do servidor em nuvem.'
        });
    }
});

app.listen(PORT, () => {
    console.log(`Servidor Radar Natal rodando na porta ${PORT}`);
});
