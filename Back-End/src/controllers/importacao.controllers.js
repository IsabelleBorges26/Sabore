const { MODELS } = require("../services/openrouterModels");

const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const MAX_TRANSCRIPT_CHARS = 6000;
let youtubeClient;
let youtubeModulePromise;

const getYouTubeClient = async () => {
    youtubeModulePromise ||= import("@distube/ytdl-core");
    const youtubeModule = await youtubeModulePromise;
    youtubeClient ||= new youtubeModule.Ytdl();
    return youtubeModule;
};

const extractYouTubeId = (input) => {
    try {
        const url = new URL(input);
        const host = url.hostname.toLowerCase().replace(/^www\./, "");
        if (host === "youtu.be") return url.pathname.split("/").filter(Boolean)[0] || null;
        if (!["youtube.com", "m.youtube.com", "music.youtube.com"].includes(host)) return null;
        if (url.pathname === "/watch") return url.searchParams.get("v");
        const parts = url.pathname.split("/").filter(Boolean);
        return ["shorts", "embed", "live"].includes(parts[0]) ? parts[1] || null : null;
    } catch {
        return null;
    }
};

const reduceTranscript = (transcript) => {
    const normalized = String(transcript || "").replace(/\s+/g, " ").trim();
    if (normalized.length <= MAX_TRANSCRIPT_CHARS) return normalized;
    return `${normalized.slice(0, 3500)}\n[trecho intermediário omitido]\n${normalized.slice(-2500)}`;
};

const parseRecipeJson = (content) => {
    const text = String(content || "").trim();
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    const candidate = fenced ? fenced[1].trim() : text;
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start === -1 || end === -1 || end <= start) {
        throw new Error("A IA não retornou uma receita em formato válido.");
    }
    return JSON.parse(candidate.slice(start, end + 1).replace(/,(\s*[}\]])/g, "$1"));
};

const validateRecipe = (recipe) => {
    if (recipe?.error) throw new Error(recipe.error);
    if (!recipe?.title || !Array.isArray(recipe.ingredients) || !recipe.ingredients.length || !Array.isArray(recipe.steps) || !recipe.steps.length) {
        throw new Error("A IA não encontrou ingredientes e etapas suficientes no vídeo.");
    }
    const uniqueItems = (items) => [...new Map(items
        .map((item) => String(item || "").replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .map((item) => [item.toLocaleLowerCase("pt-BR"), item]))
        .values()];
    return {
        ...recipe,
        title: String(recipe.title).replace(/\s+/g, " ").trim(),
        description: String(recipe.description || "").replace(/\s+/g, " ").trim(),
        ingredients: uniqueItems(recipe.ingredients).slice(0, 12),
        steps: uniqueItems(recipe.steps).slice(0, 8)
    };
};

const getYouTubeTranscript = async (videoId) => {
    const response = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
        headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
            "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8"
        }
    });
    if (!response.ok) throw new Error("Não foi possível abrir o vídeo do YouTube.");

    const html = await response.text();
    const tracksMatch = html.match(/"captionTracks":(\[.*?\])/);
    if (!tracksMatch) throw new Error("Este vídeo não possui legendas públicas para importação.");

    let tracks;
    try {
        tracks = JSON.parse(tracksMatch[1]);
    } catch {
        throw new Error("Não foi possível ler as legendas deste vídeo.");
    }

    const track = tracks.find((item) => item.languageCode?.toLowerCase().startsWith("pt"))
        || tracks.find((item) => item.kind !== "asr")
        || tracks[0];
    if (!track?.baseUrl) throw new Error("Este vídeo não possui uma faixa de legenda utilizável.");

    const captionUrl = new URL(track.baseUrl);
    captionUrl.searchParams.set("fmt", "json3");
    const captionsResponse = await fetch(captionUrl, { headers: { "User-Agent": "Mozilla/5.0" } });
    if (!captionsResponse.ok) throw new Error("Não foi possível baixar as legendas públicas do vídeo.");

    let captions;
    try {
        captions = JSON.parse(await captionsResponse.text());
    } catch {
        throw new Error("Este vídeo não disponibiliza uma transcrição pública utilizável.");
    }

    const transcript = (captions.events || [])
        .flatMap((event) => event.segs || [])
        .map((segment) => segment.utf8 || "")
        .join(" ");
    if (reduceTranscript(transcript).length < 80) {
        throw new Error("As legendas do vídeo não têm conteúdo suficiente para gerar uma receita.");
    }
    return reduceTranscript(transcript);
};

const downloadYouTubeAudio = async (url) => {
    const youtubeModule = await getYouTubeClient();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 110000);

    try {
        const info = await youtubeClient.getInfo(url, { signal: controller.signal });
        const format = youtubeModule.chooseFormat(info.formats, {
            quality: youtubeModule.Quality.HighestAudio,
            filter: { hasAudio: true, hasVideo: false }
        });
        const stream = youtubeClient.download(info, {
            format,
            highWaterMark: 1 << 20,
            signal: controller.signal
        });

        return await new Promise((resolve, reject) => {
            let settled = false;
            let ended = false;
            let totalBytes = 0;
            const chunks = [];
            const finish = (error, audio) => {
                if (settled) return;
                settled = true;
                if (error) reject(error);
                else resolve(audio);
            };

            stream.on("data", (chunk) => {
                totalBytes += chunk.length;
                if (totalBytes > MAX_AUDIO_BYTES) {
                    const error = new Error("O áudio excede o limite de 25 MB para transcrição. Use um vídeo mais curto.");
                    stream.destroy(error);
                    finish(error);
                    return;
                }
                chunks.push(chunk);
            });
            stream.once("error", (error) => {
                finish(controller.signal.aborted
                    ? new Error("O download do áudio demorou demais.")
                    : error);
            });
            stream.once("end", () => {
                ended = true;
                if (!totalBytes) return finish(new Error("O áudio do vídeo está vazio."));

                const mimeType = (format.mimeType || "audio/webm").split(";")[0];
                const extension = mimeType === "audio/mp4" ? "m4a" : (mimeType.split("/")[1] || "webm");
                finish(null, {
                    audio: Buffer.concat(chunks),
                    mimeType,
                    filename: `audio.${extension}`
                });
            });
            stream.once("close", () => {
                if (!ended) finish(new Error("O download do áudio foi encerrado antes de terminar."));
            });
        });
    } catch (error) {
        if (controller.signal.aborted) {
            throw new Error("O download do áudio demorou demais.");
        }
        throw error;
    } finally {
        clearTimeout(timeout);
    }
};

const transcribeYouTubeAudio = async (url) => {
    if (!process.env.GROQ_API_KEY) {
        throw new Error("Este vídeo não possui legenda pública. Para transcrever o áudio, adicione GROQ_API_KEY ao arquivo Back-End/.env.");
    }

    try {
        const { audio, mimeType, filename } = await downloadYouTubeAudio(url);

        const form = new FormData();
        form.append("file", new Blob([audio], { type: mimeType }), filename);
        form.append("model", "whisper-large-v3-turbo");
        form.append("language", "pt");
        form.append("response_format", "json");

        const response = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
            method: "POST",
            headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
            body: form
        });
        const body = await response.text();
        if (!response.ok) {
            throw new Error(`A transcrição do áudio falhou (${response.status}): ${body.slice(0, 180)}`);
        }

        let result;
        try {
            result = JSON.parse(body);
        } catch {
            throw new Error("O serviço de transcrição retornou uma resposta inválida.");
        }
        if (!result?.text || result.text.trim().length < 80) {
            throw new Error("O áudio não contém uma explicação suficiente para extrair uma receita.");
        }
        return reduceTranscript(result.text);
    } catch (error) {
        if (/Sign in to confirm|confirm you.re not a bot|cookies are no longer valid/i.test(error.message || "")) {
            throw new Error("O YouTube exigiu confirmação para acessar este vídeo. Configure YOUTUBE_COOKIES_PATH no backend com um arquivo de cookies válido ou tente um vídeo com legendas públicas.");
        }
        throw error;
    }
};

const getTranscriptForVideo = async (url, videoId) => {
    try {
        return await getYouTubeTranscript(videoId);
    } catch (captionError) {
        console.info("[Importação] Sem legenda pública; iniciando transcrição do áudio:", captionError.message);
        return transcribeYouTubeAudio(url);
    }
};

const generateRecipeFromTranscript = async (transcript) => {
    if (!process.env.OPENROUTER_API_KEY) {
        throw new Error("A IA de receitas não está configurada no servidor.");
    }

    const prompt = `Extraia uma receita APENAS das informações presentes na transcrição abaixo. Não invente ingredientes, quantidades ou etapas que não estejam sustentados pelo conteúdo. Responda exclusivamente com JSON válido:
{
  "title": "nome da receita",
  "description": "resumo curto da receita extraída",
  "time": 30,
  "servings": 2,
  "difficulty": "Fácil",
  "diet": "none",
  "ingredients": ["quantidade ingrediente"],
  "steps": ["passo 1", "passo 2"]
}
Qualidade obrigatória:
- Liste somente ingredientes que foram mencionados. Cada ingrediente deve ser uma linha limpa no formato "quantidade + unidade + ingrediente"; por exemplo, "3 colheres de sopa de mostarda". Nunca escreva fragmentos como "1 alho espremido"; use "1 dente de alho espremido" somente se a quantidade e o dente foram mencionados.
- Preserve medidas faladas. Se uma quantidade não foi dita, não a invente: use "a gosto" exclusivamente para sal, pimenta, ervas e temperos claramente mencionados sem medida.
- Agrupe a fala em etapas completas, curtas e numeradas pela lista, usando verbos de ação. Não mencione "vídeo", "transcrição", "chef" ou "frames" no resultado.
- Informe tempo e porções apenas se estiverem claros no conteúdo. Quando não estiverem, use 0 em time e servings.
- A descrição deve resumir o prato e a técnica em uma frase útil, sem prometer informações não citadas.
Use "none" em diet quando não houver restrição alimentar citada. Use no máximo 12 ingredientes e 8 passos. Se a transcrição não ensinar uma receita, responda com {"error":"O vídeo não contém uma receita identificável."}.
TRANSCRIÇÃO DO VÍDEO:
${transcript}`;

    const sdk = await import("@openrouter/sdk");
    const openrouter = new sdk.OpenRouter({ apiKey: process.env.OPENROUTER_API_KEY });
    let lastError = null;

    for (const model of MODELS) {
        for (let attempt = 1; attempt <= 2; attempt += 1) {
            try {
                const response = await openrouter.chat.send({
                    chatRequest: {
                        model,
                        maxCompletionTokens: 4096,
                        temperature: 0.2,
                        messages: [
                            { role: "system", content: "Voc\u00ea extrai receitas de transcri\u00e7\u00f5es culin\u00e1rias e responde somente JSON v\u00e1lido." },
                            { role: "user", content: prompt }
                        ]
                    }
                });
                return validateRecipe(parseRecipeJson(response.choices?.[0]?.message?.content));
            } catch (error) {
                lastError = error;
                console.warn(`[Importa\u00e7\u00e3o] Falha com o modelo ${model}:`, error.message);
                if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 900));
            }
        }
    }
    throw lastError || new Error("N\u00e3o foi poss\u00edvel transformar a transcri\u00e7\u00e3o em receita.");
};

const importar = async (req, res) => {
    const { url } = req.body;
    if (!url) return res.status(400).json({ erro: "A URL de importação é obrigatória." });

    const videoId = extractYouTubeId(url);
    if (!videoId) {
        return res.status(400).json({
            erro: "Por enquanto, a importação aceita links do YouTube.",
            detalhe: "Envie um link youtube.com, youtu.be, Shorts ou Live."
        });
    }

    try {
        const transcript = await getTranscriptForVideo(url, videoId);
        const recipe = await generateRecipeFromTranscript(transcript);
        if (typeof req.consumirQuotaIA === "function") {
            await req.consumirQuotaIA().catch(e => console.error("[IA] Erro ao debitar uso de vídeo:", e));
        }
        return res.status(200).json({
            platform: "youtube",
            platformLabel: '<i class="fa-brands fa-youtube"></i> YouTube',
            videoId,
            embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?rel=0`,
            thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            title: recipe.title,
            description: recipe.description || "",
            recipe: {
                time: Number(recipe.time) || 0,
                servings: Number(recipe.servings) || 0,
                difficulty: recipe.difficulty || "Médio",
                diet: recipe.diet || "none",
                ingredients: recipe.ingredients,
                steps: recipe.steps
            }
        });
    } catch (error) {
        console.error("[Importação] Erro ao importar vídeo:", error);
        const detalhe = /provider returned error|rate limit|429|503|temporarily unavailable/i.test(error.message || "")
            ? "O provedor de IA está temporariamente indisponível. Aguarde alguns segundos e tente importar novamente."
            : error.message;
        return res.status(422).json({
            erro: "Não foi possível extrair uma receita deste vídeo.",
            detalhe
        });
    }
};

module.exports = { importar };
