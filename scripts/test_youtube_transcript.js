const assert = require("node:assert/strict");
const { test } = require("node:test");
const { fetchYouTubeTranscript, fetchYouTubeAudio } = require("../Back-End/src/services/youtubeTranscript.service");

const captionUrl = "https://www.youtube.com/api/timedtext?v=ISxfm-4EHf4";
const player = {
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [
        { languageCode: "pt", baseUrl: captionUrl }
    ] } }
};
const captions = { events: [{ segs: [{ utf8: "Uma receita de teste com ingredientes e preparo suficientes para gerar uma transcrição válida." }] }] };

test("obtém legendas pelo cliente Android sem preparar o player JavaScript", async () => {
    const calls = [];
    const fetcher = async (url, options) => {
        calls.push({ url: String(url), method: options.method, body: options.body });
        return { ok: true, json: async () => player, text: async () => JSON.stringify(captions) };
    };
    const transcript = await fetchYouTubeTranscript("ISxfm-4EHf4", fetcher);
    assert.match(transcript, /receita de teste/);
    assert.equal(calls.length, 2);
    assert.equal(JSON.parse(calls[0].body).context.client.clientName, "ANDROID");
    assert.match(calls[1].url, /fmt=json3/);
});

test("tenta iOS quando o cliente Android falha", async () => {
    const clients = [];
    const fetcher = async (_url, options) => {
        if (options.method === "POST") {
            const name = JSON.parse(options.body).context.client.clientName;
            clients.push(name);
            if (name === "ANDROID") return { ok: false, status: 403 };
            return { ok: true, json: async () => player };
        }
        return { ok: true, text: async () => JSON.stringify(captions) };
    };
    await fetchYouTubeTranscript("ISxfm-4EHf4", fetcher);
    assert.deepEqual(clients, ["ANDROID", "IOS"]);
});

test("obtém áudio direto mesmo quando o player não oferece legendas", async () => {
    const mediaUrl = "https://rr1.googlevideo.com/videoplayback?id=teste";
    const fetcher = async (url, options) => {
        if (options.method === "POST") {
            return { ok: true, json: async () => ({
                playabilityStatus: { status: "OK" },
                streamingData: { adaptiveFormats: [{
                    mimeType: "audio/mp4; codecs=\"mp4a.40.2\"",
                    contentLength: "4",
                    url: mediaUrl
                }] }
            }) };
        }
        assert.equal(String(url), mediaUrl);
        return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 });
    };
    const media = await fetchYouTubeAudio("ISxfm-4EHf4", fetcher);
    assert.equal(media.audio.length, 4);
    assert.equal(media.mimeType, "audio/mp4");
});
