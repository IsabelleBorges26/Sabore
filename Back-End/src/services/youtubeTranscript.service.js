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

const fetchYouTubeTranscript = async (videoId, fetcher = fetch) => {
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) throw new Error("ID de vídeo inválido.");
    let lastError;

    for (const client of CLIENTS) {
        try {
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
            const player = await response.json();
            const tracks = player.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
            if (!tracks.length) throw new Error(`InnerTube ${client.name}: sem legendas disponíveis.`);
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

module.exports = { fetchYouTubeTranscript };
