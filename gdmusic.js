/**
 * GD音乐台 MusicFree 插件
 *
 * 2026-12-14 重大简化：站点官方开放 API 域名 music-api.gdstudio.xyz，
 * 全接口免签名。旧的魔改 MD5 签名库（约 76KB）整个移除，
 * 不再需要每次站点换 crc32.min.js 版本就跟进替换。
 *
 * 官方文档：https://music-api.gdstudio.xyz/api.php
 * 频率限制：10秒内 ≤5 次，1分钟内 ≤10 次（429=超额，503=繁忙）
 */

const axios = require('axios');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const API_HOST = 'music-api.gdstudio.xyz';
const SOURCE = 'netease';
const COUNT = 20;

function urlEncode(a) {
    if (a == null) return '';
    if (typeof a !== 'string') a = String(a);
    return encodeURIComponent(a)
        .replace(/\(/g, '%28').replace(/\)/g, '%29')
        .replace(/\*/g, '%2A').replace(/'/g, '%27').replace(/!/g, '%21');
}

function getBase() {
    // 用户变量可覆盖 API 域名（备用节点），默认走官方免签名域名
    try {
        if (typeof env !== 'undefined' && env.getUserVariables) {
            const v = env.getUserVariables();
            if (v && v.host) return 'https://' + String(v.host).replace(/^https?:\/\//, '');
        }
    } catch (e) { /* 用户变量不可用时用默认节点 */ }
    return 'https://' + API_HOST;
}

function getProxy() {
    try {
        if (typeof env !== 'undefined' && env.getUserVariables) {
            const v = env.getUserVariables();
            if (v && v.proxy) {
                const u = new URL(v.proxy);
                return { protocol: u.protocol.replace(':', ''), host: u.hostname, port: Number(u.port) || 80 };
            }
        }
    } catch (e) { /* 代理地址无效时按直连处理 */ }
    return false;
}

function fullUrl(u, base) {
    if (!u) return '';
    if (String(u).substring(0, 4) === 'http') return u;
    if (String(u).substring(0, 2) === '//') return 'https:' + u;
    return String(base).replace(/\/$/, '') + '/' + String(u).replace(/^\//, '');
}

// 新 API 域名全接口免签名，直接带参数请求即可
async function api(params) {
    const base = getBase();
    const query = [];
    const keys = Object.keys(params);
    for (let i = 0; i < keys.length; i++) {
        if (params[keys[i]] != null) query.push(keys[i] + '=' + params[keys[i]]);
    }
    const res = await axios.get(base + '/api.php?' + query.join('&'), {
        headers: {
            'User-Agent': UA,
            'X-Requested-With': 'XMLHttpRequest',
            'Accept': 'application/json, text/javascript, */*; q=0.01',
        },
        timeout: 15000,
        proxy: getProxy(),
    });
    return res.data;
}

function artistText(a) {
    if (typeof a === 'string') return a;
    if (Array.isArray(a)) return a.join(', ');
    return '未知';
}

function mapSong(b) {
    const ex = b.extra_data || {};
    return {
        id: String(b.id),
        title: b.name || '未知歌曲',
        artist: artistText(b.artist),
        album: b.album || '',
        duration: parseInt(ex.duration || 0, 10),
        source: b.source || SOURCE,
        url_id: b.url_id || b.id,
        pic_id: b.pic_id,
        lyric_id: b.lyric_id || b.id,
        has_hires: !!ex.has_hires,
        isrc: String(ex.isrc || ''),
    };
}

// 网易云原始曲目 -> MusicItem（playlist 接口与 importPlaylist 共用）
function mapTrack(m) {
    const al = m.al || {};
    const ar = Array.isArray(m.ar) ? m.ar.map(function (x) { return x && x.name; }).filter(Boolean).join(', ') : '';
    return {
        id: String(m.id),
        title: m.name || '未知歌曲',
        artist: ar || '未知',
        album: al.name || '',
        artwork: al.picUrl || '',
        duration: parseInt((m.dt || 0) / 1000, 10),
        source: SOURCE,
        url_id: m.id,
        lyric_id: m.id,
        pic_id: al.pic,
    };
}

// 从链接/分享文案/纯数字里提取歌单 ID
function extractPlaylistId(text) {
    if (text == null) throw new Error('请输入歌单链接或 ID');
    const s = String(text).trim();
    if (!s) throw new Error('请输入歌单链接或 ID');
    if (/^\d+$/.test(s)) return s;
    let m = s.match(/[?&#/]id=(\d+)/);
    if (m) return m[1];
    m = s.match(/playlist[/#](\d+)/);
    if (m) return m[1];
    m = s.match(/(\d{6,})/);
    if (m) return m[1];
    throw new Error('无法从输入中识别歌单 ID，请粘贴网易云歌单链接或纯数字 ID');
}

module.exports = {
    platform: 'GD音乐台',
    version: '0.0.5',
    srcUrl: 'https://raw.githubusercontent.com/wlp20190201301-sudo/musicfree-gdmusic/main/gdmusic.js',
    author: '李海',
    description: 'GD音乐台官方 API（music-api.gdstudio.xyz），全接口免签名。支持搜索、播放、歌词、封面、歌单与导入网易云歌单。国内直连可用，代理留空即可。',
    supportedSearchType: ['music'],
    hints: {
        importPlaylist: ['支持网易云歌单链接或纯数字 ID，例如 https://music.163.com/playlist?id=123456'],
    },
    userVariables: [
        { key: 'host', name: 'API 域名', hint: '默认 music-api.gdstudio.xyz，一般不用改' },
        { key: 'proxy', name: '代理地址', hint: '可选，如 http://127.0.0.1:7897；留空则直连' },
    ],

    async search(query, page, type) {
        if (type !== 'music') return { isEnd: true, data: [] };
        const name = urlEncode(query);
        const data = await api({
            types: 'search', count: COUNT, source: SOURCE, pages: page, name: name,
        });
        if (!Array.isArray(data) || data.length === 0) return { isEnd: true, data: [] };
        const list = [];
        for (let i = 0; i < data.length; i++) {
            if (data[i] && data[i].id) list.push(mapSong(data[i]));
        }
        return { isEnd: data.length < COUNT, data: list };
    },

    async getMediaSource(musicItem, quality) {
        const id = urlEncode(String(musicItem.url_id || musicItem.id));
        const brMap = { low: 128, standard: 320, high: 999, super: 999 };
        const br = brMap[quality] || 320;
        const data = await api({
            types: 'url', id: id, source: musicItem.source || SOURCE, br: br,
        });
        if (!data || !data.url) return null;
        return {
            url: fullUrl(data.url, getBase()),
            headers: { 'user-agent': UA },
            maxAge: 300,
            quality: quality,
        };
    },

    async getLyric(musicItem) {
        const id = urlEncode(String(musicItem.lyric_id || musicItem.id));
        const data = await api({
            types: 'lyric', id: id, source: musicItem.source || SOURCE,
        });
        if (!data || !data.lyric) return { rawLrc: '' };
        return { rawLrc: data.lyric, translation: data.tlyric || '' };
    },

    async getMusicInfo(musicItem) {
        if (!musicItem.pic_id) return {};
        const id = urlEncode(String(musicItem.pic_id));
        const data = await api({
            types: 'pic', id: id, source: musicItem.source || SOURCE, size: 300,
        });
        if (data && data.url) return { artwork: fullUrl(data.url, getBase()) };
        return {};
    },

    async getPlaylistInfo(playlistItem, page) {
        const id = urlEncode(String(playlistItem.id));
        const data = await api({ types: 'playlist', id: id });
        const pl = data && data.playlist;
        if (!pl) return { isEnd: true, musicList: [] };
        const tracks = Array.isArray(pl.tracks) ? pl.tracks : [];
        const musicList = [];
        for (let i = 0; i < tracks.length; i++) {
            if (tracks[i] && tracks[i].id) musicList.push(mapTrack(tracks[i]));
        }
        const result = { isEnd: true, musicList: musicList };
        if (page === 1) {
            result.playlistItem = {
                id: String(pl.id),
                title: pl.name || '',
                artwork: pl.coverImgUrl || '',
                artist: (pl.creator && pl.creator.nickname) || '',
                description: pl.description || '',
                playCount: pl.playCount || 0,
                worksNum: pl.trackCount || 0,
                createAt: pl.createTime || 0,
            };
        }
        return result;
    },

    async importPlaylist(urlLike) {
        const s = String(urlLike == null ? '' : urlLike);
        // 明确不是网易云的链接直接拒绝，避免拿错 ID 拉回不相干数据
        if (/music\.qq\.com|kugou\.com|kuwo\.cn|migu\.com/i.test(s) && !/music\.163\.com|y\.music\.163\.com/i.test(s)) {
            throw new Error('当前仅支持网易云歌单（GD音乐台歌单接口只对接网易云）');
        }
        const rawId = extractPlaylistId(s);
        const id = urlEncode(rawId);
        const data = await api({ types: 'playlist', id: id });
        const pl = data && data.playlist;
        if (!pl) throw new Error('未读取到歌单，请检查链接或稍后重试');
        const tracks = Array.isArray(pl.tracks) ? pl.tracks : [];
        const musicList = [];
        for (let i = 0; i < tracks.length; i++) {
            if (tracks[i] && tracks[i].id) musicList.push(mapTrack(tracks[i]));
        }
        if (!musicList.length) throw new Error('歌单为空或没有可导入的曲目');
        return musicList;
    },
};
