const CLIENTS = [
    {
        name: "ANDROID",
        version: "20.10.38",
        userAgent: "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip",
        device: { androidSdkVersion: 30 }
    },
    {
        name: "IOS",
        version: "20.10.4",
        userAgent: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_0 like Mac OS X)",
        device: { deviceModel: "iPhone16,2" }
    }
];

const transcriptFromEvents = (events) => (events || [])
    .flatMap(event => event.segs || [])
    .map(segment => segment.utf8 || "")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

const requestPlayer = async (videoId, client, fetcher) => {
    const response = await fetcher("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "User-Agent": client.userAgent,
            "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8"
        },
        body: JSON.stringify({
            context: { client: {
                clientName: client.name,
                clientVersion: client.version,
                hl: "pt",
                gl: "BR",
                ...client.device
            } },
            videoId
        }),
        signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error(`InnerTube ${client.name}: HTTP ${response.status}`);
    return response.json();
};

const fetchYouTubeTranscript = async (videoId, fetcher = fetch) => {
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) throw new Error("ID de vídeo inválido.");
    let lastError;

    for (const client of CLIENTS) {
        try {
            const player = await requestPlayer(videoId, client, fetcher);
            const tracks = player.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
            if (!tracks.length) throw new Error(`InnerTube ${client.name}: sem legendas disponíveis (${player.playabilityStatus?.status || "status desconhecido"}).`);
            const preferred = [
                ...tracks.filter(track => track.languageCode?.toLowerCase().startsWith("pt")),
                ...tracks.filter(track => track.kind === "asr"),
                ...tracks
            ];
            for (const track of [...new Set(preferred)]) {
                if (!track.baseUrl) continue;
                const captionUrl = new URL(track.baseUrl);
                if (captionUrl.hostname !== "www.youtube.com") continue;
                captionUrl.searchParams.set("fmt", "json3");
                const captionsResponse = await fetcher(captionUrl, {
                    headers: { "User-Agent": client.userAgent },
                    signal: AbortSignal.timeout(8000)
                });
                if (!captionsResponse.ok) continue;
                const rawCaptions = await captionsResponse.text();
                if (!rawCaptions) continue;
                const transcript = transcriptFromEvents(JSON.parse(rawCaptions).events);
                if (transcript.length >= 80) return transcript;
            }
            throw new Error(`InnerTube ${client.name}: legendas vazias.`);
        } catch (error) {
            lastError = error;
            console.warn(`[Importação] Legendas pelo cliente ${client.name} indisponíveis:`, error.message);
        }
    }
    throw lastError || new Error("Não foi possível obter as legendas do vídeo.");
};

const fetchYouTubeAudio = async (videoId, fetcher = fetch) => {
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) throw new Error("ID de vídeo inválido.");
    const maxBytes = 25 * 1024 * 1024;
    let lastError;
    for (const client of CLIENTS) {
        try {
            const player = await requestPlayer(videoId, client, fetcher);
            const formats = (player.streamingData?.adaptiveFormats || [])
                .filter(format => format.mimeType?.startsWith("audio/") && format.url)
                .sort((a, b) => Number(a.contentLength || Infinity) - Number(b.contentLength || Infinity));
            const format = formats.find(item => !item.contentLength || Number(item.contentLength) <= maxBytes);
            if (!format) throw new Error(`InnerTube ${client.name}: áudio indisponível (${player.playabilityStatus?.status || "status desconhecido"}).`);
            const mediaUrl = new URL(format.url);
            if (mediaUrl.protocol !== "https:" || !mediaUrl.hostname.endsWith(".googlevideo.com")) {
                throw new Error("O YouTube retornou uma URL de áudio inválida.");
            }
            const response = await fetcher(mediaUrl, { signal: AbortSignal.timeout(30000) });
            if (!response.ok) throw new Error(`Download do áudio: HTTP ${response.status}`);
            const declaredLength = Number(response.headers.get("content-length"));
            if (declaredLength > maxBytes) throw new Error("O áudio excede o limite de 25 MB para transcrição.");
            const chunks = [];
            let totalBytes = 0;
            for await (const chunk of response.body) {
                totalBytes += chunk.byteLength;
                if (totalBytes > maxBytes) {
                    await response.body.cancel().catch(() => {});
                    throw new Error("O áudio excede o limite de 25 MB para transcrição.");
                }
                chunks.push(Buffer.from(chunk));
            }
            if (!totalBytes) throw new Error("O YouTube retornou um áudio vazio.");
            const mimeType = format.mimeType.split(";")[0];
            return {
                audio: Buffer.concat(chunks),
                mimeType,
                filename: mimeType === "audio/mp4" ? "audio.m4a" : "audio.webm"
            };
        } catch (error) {
            lastError = error;
            console.warn(`[Importação] Áudio pelo cliente ${client.name} indisponível:`, error.message);
        }
    }
    throw lastError || new Error("Não foi possível obter o áudio do vídeo.");
};

module.exports = { fetchYouTubeTranscript, fetchYouTubeAudio };
