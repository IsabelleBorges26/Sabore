const prisma = require("../data/prisma");
const { MODELS } = require("../services/openrouterModels");
// A análise por foto usa exclusivamente os modelos gratuitos definidos no serviço.
const PHOTO_VISION_MODELS = MODELS;
const systemPrompt = `Você é o Chef Saboré IA. Responda exclusivamente com JSON válido, sem Markdown ou texto fora do objeto.
- Para conversa, dúvidas ou listas de ideias/opções, use isRecipe:false e preencha apenas o campo message (evite símbolos como ### ou ---; use texto limpo e listas simples).
- Para UMA receita específica solicitada, use isRecipe:true e siga o formato:
{"isRecipe":true,"message":"","title":"","description":"","ingredients":[""],"steps":[""],"time":0,"difficulty":"Fácil","category":""}
- Para DUAS OU MAIS receitas solicitadas de uma vez (ex: "quero a 1 e a 2", "faz essas duas"), use isRecipe:true com o array "recipes":
{"isRecipe":true,"message":"Aqui estão as receitas completas que você escolheu:","recipes":[{"title":"","description":"","ingredients":[""],"steps":[""],"time":0,"difficulty":"Fácil","category":""}]}
Regras de contexto, preferências do perfil e memória da conversa:
- Você SEMPRE recebe o histórico recente da conversa nas mensagens anteriores. Leia-o com atenção!
- Se o usuário responder com números ou referências ao que você acabou de listar (ex: "1", "2", "1 e 2", "a primeira", "faz essa", "quero essas duas"), identifique exatamente os pratos correspondentes na sua resposta anterior e entregue as receitas completas imediatamente. Nunca diga que não recebeu a lista anterior quando ela estiver no histórico.
- SEMPRE leve em consideração as "Preferências Culinárias" e a "Biografia/Objetivo" do perfil do usuário ao sugerir ideias ou montar receitas, adaptando ingredientes, estilo e recomendações ao gosto dele (a menos que o usuário peça algo diferente na mensagem atual).
Regras culinárias obrigatórias:
- A receita deve ser tecnicamente coerente com o prato, ingredientes e método pedido. Nunca use uma técnica incompatível: bolo, massa, cobertura e chocolate são assados, derretidos, batidos ou incorporados; não são grelhados, a menos que o usuário peça isso explicitamente.
- Cada etapa precisa ser executável, em ordem lógica, com verbo claro. Não invente equipamentos, ingredientes, temperaturas, medidas, dietas ou alegações nutricionais sem base no pedido.
- Para um doce assado, inclua preparo da massa, forma, forno e ponto de cozimento; cobertura é feita separadamente quando houver.
- Liste ingredientes com quantidade e unidade quando a medida for conhecida; do contrário, escreva somente o ingrediente ou "a gosto" para temperos.
- Respeite restrições alimentares e porções do usuário. Use dificuldade somente entre Fácil, Médio e Difícil.
- description deve ser um resumo curto e útil, sem tabela nutricional inventada.`;
function parseJSONRecipe(text) {
    let cleanText = text.trim();
    const match = cleanText.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    if (match) {
        cleanText = match[1].trim();
    }
    const cleanTrailingCommas = (str) => {
        return str.replace(/,(\s*[\]}])/g, '$1');
    };
    const escapeRawNewlinesInStrings = (str) => {
        let out = '';
        let inString = false;
        let escaped = false;
        for (let i = 0; i < str.length; i++) {
            const ch = str[i];
            if (escaped) {
                out += ch;
                escaped = false;
                continue;
            }
            if (ch === '\\') {
                out += ch;
                escaped = true;
                continue;
            }
            if (ch === '"') {
                inString = !inString;
                out += ch;
                continue;
            }
            if (inString && ch === '\n') { out += '\\n'; continue; }
            if (inString && ch === '\r') { out += '\\r'; continue; }
            if (inString && ch === '\t') { out += '\\t'; continue; }
            out += ch;
        }
        return out;
    };
    const tryParse = (str) => {
        const cleaned = cleanTrailingCommas(str);
        try {
            return JSON.parse(cleaned);
        } catch {
            return JSON.parse(cleanTrailingCommas(escapeRawNewlinesInStrings(cleaned)));
        }
    };
    try {
        return tryParse(cleanText);
    } catch (e) {
        // Tenta localizar qualquer objeto JSON válido dentro do texto (mesmo se houver texto antes/depois)
        let searchFrom = 0;
        while (searchFrom < cleanText.length) {
            const start = cleanText.indexOf('{', searchFrom);
            if (start === -1) break;
            const end = cleanText.lastIndexOf('}');
            if (end > start) {
                const candidate = cleanText.substring(start, end + 1);
                try {
                    return tryParse(candidate);
                } catch {
                    // Tenta também fechar até o primeiro '}' balanceado a partir de start
                    let depth = 0;
                    let inStr = false;
                    let esc = false;
                    for (let i = start; i < cleanText.length; i++) {
                        const ch = cleanText[i];
                        if (esc) { esc = false; continue; }
                        if (ch === '\\') { esc = true; continue; }
                        if (ch === '"') { inStr = !inStr; continue; }
                        if (!inStr) {
                            if (ch === '{') depth++;
                            else if (ch === '}') {
                                depth--;
                                if (depth === 0) {
                                    try {
                                        return tryParse(cleanText.substring(start, i + 1));
                                    } catch {
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }
            }
            searchFrom = start + 1;
        }
        throw e;
    }
}

const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const extractModelContent = (response) => response?.choices?.[0]?.message?.content?.trim() || "";

async function generatePhotoRecipeContent(systemInstruction, userInstruction) {
    const failures = [];

    if (process.env.OPENROUTER_API_KEY) {
        try {
            const sdk = await import("@openrouter/sdk");
            const openrouter = new sdk.OpenRouter({ apiKey: process.env.OPENROUTER_API_KEY });
            for (const model of MODELS) {
                for (let attempt = 1; attempt <= 2; attempt += 1) {
                    try {
                        console.log(`[IA Vision Recipe] Tentando OpenRouter: ${model} (tentativa ${attempt})`);
                        const response = await openrouter.chat.send({
                            chatRequest: {
                                model,
                                temperature: 0.25,
                                maxCompletionTokens: 2200,
                                messages: [
                                    { role: "system", content: systemInstruction },
                                    { role: "user", content: userInstruction }
                                ]
                            }
                        });
                        const content = extractModelContent(response);
                        if (!content) throw new Error("O modelo retornou uma resposta vazia.");
                        const parsed = parseJSONRecipe(content);
                        if (!Array.isArray(parsed.ingredients) || !parsed.ingredients.length || !Array.isArray(parsed.steps) || !parsed.steps.length) {
                            throw new Error("O modelo retornou uma receita incompleta.");
                        }
                        return JSON.stringify(parsed);
                    } catch (error) {
                        const detail = error?.message || String(error);
                        failures.push(`OpenRouter/${model}: ${detail}`);
                        console.warn(`[IA Vision Recipe] Falha no ${model}:`, detail);
                        if (attempt < 2) await pause(800);
                    }
                }
            }
        } catch (error) {
            const detail = error?.message || String(error);
            failures.push(`OpenRouter SDK: ${detail}`);
            console.warn("[IA Vision Recipe] OpenRouter indisponível:", detail);
        }
    }

    console.error("[IA Vision Recipe] Nenhum provedor respondeu:", failures);
    throw new Error("Nenhum provedor de IA respondeu no momento. Aguarde alguns segundos e tente novamente.");
}
const gerar = async (req, res) => {
    const usuarioId = req.usuario.id;
    const { prompt, ingredients, maxTime, diet, difficulty, servings, userBio, userPrefs, history } = req.body;
    const sanitizedHistory = Array.isArray(history)
        ? history
            .slice(-10)
            .filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
            .map(m => ({ role: m.role, content: m.content.trim().slice(0, 3000) }))
        : [];
    let userFavorites = [];
    let userBooks = [];
    try {
        const favoritos = await prisma.favorito.findMany({
            where: { usuarioId },
            include: {
                receita: {
                    select: {
                        titulo: true,
                        dificuldade: true,
                        tempoPreparo: true
                    }
                }
            }
        });
        userFavorites = favoritos.map(f => f.receita);
        const livros = await prisma.livro.findMany({
            where: { usuarioId },
            select: {
                titulo: true,
                tag: true,
                _count: {
                    select: { receitas: true }
                }
            }
        });
        userBooks = livros;
    } catch (dbErr) {
        console.warn("[Chef IA] Falha ao consultar histórico do usuário no banco:", dbErr);
    }
    let contextInstructions = "";
    if (userFavorites.length > 0) {
        contextInstructions += `\nReceitas Favoritas do Usuário:\n` + userFavorites.map(f => `- ${f.titulo} (${f.dificuldade || 'Fácil'}, ${f.tempoPreparo || 15} min)`).join("\n");
    }
    if (userBooks.length > 0) {
        contextInstructions += `\nColeções/Livros de Receita do Usuário:\n` + userBooks.map(b => `- ${b.titulo} (Tag: ${b.tag}, contendo ${b._count.receitas} receitas)`).join("\n");
    }
    if (userBio) {
        contextInstructions += `\nObjetivo/Biografia do Usuário: "${userBio}"`;
    }
    if (userPrefs) {
        contextInstructions += `\nPreferências Culinárias: [${userPrefs}]`;
    }
    const userPrompt = `Mensagem ou pedido do usuário: "${prompt || ''}".
Ingredientes disponíveis na geladeira: [${ingredients || ''}].
Configurações/Filtros do usuário:
- Tempo máximo de preparo: ${maxTime || 60} minutos.
- Restrição alimentar: ${diet || 'nenhuma'}.
- Dificuldade desejada: ${difficulty || 'Qualquer'}.
- Porções: ${servings || 2} porções.
INFORMAÇÕES DE PREFERÊNCIAS E HISTÓRICO DO USUÁRIO:${contextInstructions || '\nNenhuma cadastrada ainda.'}
Diretrizes de resposta:
1. Se a mensagem do usuário for uma saudação, dúvida culinária, bate-papo geral OU solicitação de ideias, opções, sugestões ou listas de receitas (ex: "me dê ideias do que cozinhar com frango", "quais receitas posso fazer?"), defina "isRecipe" como false. Interaja amigavelmente e liste as sugestões/ideias no campo "message" como texto conversacional estruturado (usando listas com '-' ou '1.'). Não monte uma receita estruturada.
2. Se o usuário pedir explicitamente para criar, detalhar os ingredientes e passo a passo de uma receita específica (ex: "me dê a receita de frango grelhado", "monte uma receita com os ingredientes da geladeira"), defina "isRecipe" como true e preencha os respectivos campos de receita ("title", "description", "ingredients", "steps", etc.).
3. Adapte o tom da conversa ("message" ou "description") com base no perfil e preferências do usuário.`;
    try {
        const sdk = await import("@openrouter/sdk");
        const openrouter = new sdk.OpenRouter({
            apiKey: process.env.OPENROUTER_API_KEY
        });
        let recipe = null;
        let lastError = null;
        const modelQueue = [...MODELS, MODELS[MODELS.length - 1]];
        for (const model of modelQueue) {
            try {
                console.log(`[Chef IA] Enviando requisição para o modelo ${model}...`);
                const response = await openrouter.chat.send({
                    chatRequest: {
                        model: model,
                        temperature: 0.25,
                        maxCompletionTokens: 2500,
                        messages: [
                            { role: "system", content: systemPrompt },
                            ...sanitizedHistory,
                            { role: "user", content: userPrompt }
                        ]
                    }
                });
                const choice = response.choices?.[0]?.message;
                const content = choice?.content?.trim() || (choice?.reasoning?.includes("{") ? choice.reasoning.trim() : "");
                if (!content || !content.includes("{")) {
                    throw new Error("O modelo não retornou JSON válido.");
                }
                try {
                    const parsed = parseJSONRecipe(content);
                    if (typeof parsed?.isRecipe !== "boolean") throw new Error("Resposta incompleta do modelo.");
                    if (parsed.isRecipe) {
                        const validRecipes = Array.isArray(parsed.recipes)
                            ? parsed.recipes.filter(r => r && r.title && Array.isArray(r.ingredients) && r.ingredients.length && Array.isArray(r.steps) && r.steps.length)
                            : [];
                        const hasMulti = validRecipes.length > 0;
                        const hasSingle = Boolean(parsed.title && Array.isArray(parsed.ingredients) && parsed.ingredients.length && Array.isArray(parsed.steps) && parsed.steps.length);
                        if (hasMulti) {
                            parsed.recipes = validRecipes;
                        } else if (!hasSingle) {
                            if (String(parsed.message || "").trim()) {
                                parsed.isRecipe = false;
                            } else {
                                throw new Error("Receita incompleta do modelo.");
                            }
                        }
                    }
                    if (!parsed.isRecipe && !String(parsed.message || "").trim()) throw new Error("Mensagem vazia do modelo.");
                    recipe = parsed;
                    console.log(`[Chef IA] Sucesso com o modelo ${model}!`);
                    break;
                } catch (parseError) {
                    console.warn(`[Chef IA] O modelo ${model} não retornou JSON válido. Tentando o próximo...`);
                    lastError = parseError;
                }
            } catch (err) {
                console.warn(`[Chef IA] Erro com o modelo ${model}:`, err.message || err);
                lastError = err;
            }
        }
        if (!recipe) {
            const msg = lastError?.message || "";
            if (/JSON|Unexpected token|Unterminated/i.test(msg)) {
                throw new Error("A IA retornou uma resposta fora do formato esperado. Tente enviar novamente.");
            }
            throw new Error(msg || "Todos os modelos do OpenRouter falharam.");
        }
        if (typeof req.consumirQuotaIA === "function") {
            await req.consumirQuotaIA().catch(e => console.error("[IA] Erro ao debitar uso:", e));
        }
        res.status(200).json(recipe);
    } catch (error) {
        console.error("[Chef IA] Erro ao gerar receita com IA:", error);
        res.status(500).json({ 
            erro: "Erro ao gerar receita por IA.", 
            detalhe: error.message 
        });
    }
};
const analisarFoto = async (req, res) => {
    const { image } = req.body;
    if (!image) {
        return res.status(400).json({ erro: "Imagem não fornecida." });
    }
    try {
        let mimeType = "image/jpeg";
        let base64Data = image;
        if (image.startsWith("data:")) {
            const matches = image.match(/^data:([^;]+);base64,(.+)$/);
            if (matches) {
                mimeType = matches[1];
                base64Data = matches[2];
            }
        }
        const imageUrl = image.startsWith("data:") ? image : `data:${mimeType};base64,${base64Data}`;
        console.log("[IA Vision] Enviando imagem para HuggingFace classificação...");
        const imageBuffer = Buffer.from(base64Data, "base64");
        const hfToken = process.env.HF_TOKEN;
        const hfClassificationModels = [
            "nateraw/food",
            "google/vit-base-patch16-224",
        ];
        let imageCaption = null;
        if (hfToken) {
            for (const modelId of hfClassificationModels) {
                try {
                    const hfResponse = await fetch(
                        `https://router.huggingface.co/hf-inference/models/${modelId}`,
                        {
                            method: "POST",
                            headers: {
                                "Authorization": `Bearer ${hfToken}`,
                                "Content-Type": mimeType,
                            },
                            body: imageBuffer
                        }
                    );
                    if (hfResponse.ok) {
                        const hfData = await hfResponse.json();
                        if (Array.isArray(hfData) && hfData.length > 0) {
                            const topLabels = hfData
                                .filter(d => d.score > 0.05)
                                .slice(0, 3)
                                .map(d => d.label);
                            if (topLabels.length > 0) {
                                imageCaption = topLabels.join(", ");
                                console.log(`[IA Vision] HuggingFace (${modelId}) labels: "${imageCaption}"`);
                                break;
                            }
                        }
                    } else {
                        const errText = await hfResponse.text();
                        console.warn(`[IA Vision] HuggingFace ${modelId} falhou (${hfResponse.status}):`, errText.substring(0, 200));
                    }
                } catch (hfErr) {
                    console.warn(`[IA Vision] Erro HuggingFace ${modelId}:`, hfErr.message);
                }
            }
        } else {
            console.warn("[IA Vision] HF_TOKEN não configurado, pulando classificação HuggingFace.");
        }
        const sdk = await import("@openrouter/sdk");
        const openrouter = new sdk.OpenRouter({ apiKey: process.env.OPENROUTER_API_KEY });
        const jsonSchema = `{
  "title": "Nome provável do prato em português, sem afirmar detalhes que não aparecem na imagem",
  "dishName": "Nome curto do prato em português, sem exclamação",
  "detections": [
    { "name": "Componente visível", "role": "principal | acompanhamento | finalização" }
  ]
}`;
        let content = null;
        let lastError = null;
        if (imageCaption) {
            console.log("[IA Vision] Enviando labels para Gemma via OpenRouter...");
            const gemmaPrompt = `Observe a imagem anexada diretamente; os rótulos automáticos em inglês costumam errar pratos brasileiros e devem ser ignorados se não baterem com o que você vê: "${imageCaption}".
Identifique o prato principal pela aparência, cor, textura e corte dos alimentos:
- Palitos finos, crocantes e dourados de batata servidos ao lado de molho cremoso alaranjado/bege e arroz branco são "batata palha" (acompanhamento típico de "Estrogonofe"), NUNCA "queijo ralado" (que é fino, branco/pálido e derretido ou polvilhado sobre massas/gratinados).
- O "title" e o "dishName" devem nomear o PRATO PRINCIPAL (ex: "Estrogonofe com arroz e batata palha"), nunca apenas o acompanhamento (não chame de "Arroz cremoso" quando há estrogonofe/carne/frango ao molho).
- Não afirme camarão sem corpo curvo segmentado visível, nem linguiça sem formato cilíndrico ou corte característico. Se a proteína no molho cremoso não puder ser distinguida com certeza, use "estrogonofe" ou "carne/frango ao molho cremoso".
Liste apenas componentes alimentares visíveis, com role "principal", "acompanhamento" ou "finalização". Folhas presas a morangos fazem parte da fruta; ervas usadas só para decorar (como um raminho de salsa) são "finalização". Não inclua louça, sombras, reflexos ou temperos invisíveis. Sem percentuais. Se não houver comida identificável, use title "Prato não identificado" e detections [].
Responda em português e exclusivamente com JSON válido, sem markdown ou texto extra:
${jsonSchema}`;
            for (const model of PHOTO_VISION_MODELS) {
                try {
                    const response = await openrouter.chat.send({
                        chatRequest: {
                            model,
                            messages: [{ role: "user", content: [
                                { type: "text", text: gemmaPrompt },
                                { type: "image_url", image_url: { url: imageUrl } }
                            ] }]
                        }
                    });
                    const parsed = parseJSONRecipe(extractModelContent(response));
                    if (!parsed?.title && !parsed?.dishName) throw new Error("Resposta incompleta do modelo.");
                    content = JSON.stringify(parsed);
                    console.log(`[IA Vision] Sucesso via HuggingFace + ${model}!`);
                    break;
                } catch (err) {
                    console.warn(`[IA Vision] Falha com ${model}:`, err.message);
                    lastError = err;
                }
            }
        }
        if (!content) {
            console.log("[IA Vision] Fallback: enviando imagem diretamente para OpenRouter visão...");
            const visionPrompt = `Analise a imagem diretamente e identifique o prato em português pela aparência, cor, textura e formato:
- Palitos finos, crocantes e dourados de batata servidos com arroz branco e molho cremoso alaranjado/bege são "batata palha" (acompanhamento de "Estrogonofe"), NUNCA "queijo ralado".
- Coloque em "title" e "dishName" o PRATO PRINCIPAL (ex: "Estrogonofe com arroz e batata palha"), nunca apenas o acompanhamento.
- Não infira camarão sem corpo curvo segmentado visível, nem linguiça sem forma cilíndrica ou corte característico. Se a proteína estiver ambígua, descreva o prato sem adivinhar.
Liste só componentes comestíveis visíveis como "principal", "acompanhamento" ou "finalização". Folhas do morango fazem parte da fruta; ervas usadas só para decorar são "finalização". Exclua louça, reflexos, sombras e temperos invisíveis. Não retorne percentuais. Se não houver comida identificável, use title "Prato não identificado" e detections []. Retorne só JSON:
${jsonSchema}`;
            for (const model of PHOTO_VISION_MODELS) {
                try {
                    console.log(`[IA Vision] Tentando modelo de visão: ${model}...`);
                    const fetchRes = await fetch("https://openrouter.ai/api/v1/chat/completions", {
                        method: "POST",
                        headers: {
                            "Authorization": `Bearer ${process.env.OPENROUTER_API_KEY}`,
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify({
                            model: model,
                            messages: [
                                {
                                    role: "user",
                                    content: [
                                        { type: "text", text: visionPrompt },
                                        { type: "image_url", image_url: { url: imageUrl } }
                                    ]
                                }
                            ]
                        })
                    });
                    if (fetchRes.ok) {
                        const data = await fetchRes.json();
                        const candidate = data.choices?.[0]?.message?.content || data.choices?.[0]?.message?.reasoning;
                        if (candidate) {
                            const parsed = parseJSONRecipe(candidate);
                            if (!parsed?.title && !parsed?.dishName) throw new Error("Resposta incompleta do modelo.");
                            content = JSON.stringify(parsed);
                            console.log(`[IA Vision] Sucesso via visão direta (${model})!`);
                            break;
                        }
                    } else {
                        const errBody = await fetchRes.text();
                        console.warn(`[IA Vision] Modelo ${model} retornou ${fetchRes.status}:`, errBody.substring(0, 150));
                    }
                } catch (err) {
                    console.warn(`[IA Vision] Erro visão direta (${model}):`, err.message);
                    lastError = err;
                }
            }
        }
        if (!content) {
            throw new Error(lastError ? lastError.message : "Todos os modelos de análise de imagem falharam.");
        }
        console.log("[IA Vision] Resposta bruta da IA:", content.substring(0, 300));
        
        let parsedData = null;
        try {
            parsedData = parseJSONRecipe(content);
        } catch (parseErr) {
            const jsonMatch = content.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                const cleanJson = jsonMatch[0].replace(/,(\s*[\]}])/g, '$1');
                try {
                    parsedData = JSON.parse(cleanJson);
                } catch (innerErr) {
                    console.warn("[IA Vision] Falha no regex JSON padrão:", innerErr.message);
                }
            }
        }

        if (!parsedData || typeof parsedData !== "object") throw new Error("A IA não retornou uma análise válida da imagem.");

        if (!parsedData.title && parsedData.dishName) parsedData.title = parsedData.dishName.replace(/!$/, "");
        if (!parsedData.dishName && parsedData.title) parsedData.dishName = `${parsedData.title} Identificado!`;
        if (!Array.isArray(parsedData.detections)) parsedData.detections = [];
        parsedData.detections = parsedData.detections
            .filter(item => item && typeof item.name === "string" && item.name.trim())
            .slice(0, 6)
            .map(item => {
                const rawRole = String(item.role || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
                const role = ["finalizacao", "decoracao", "guarnicao", "garnish", "enfeite"].includes(rawRole)
                    ? "finalização"
                    : (["acompanhamento", "side"].includes(rawRole) ? "acompanhamento" : "principal");
                return { name: item.name.trim().slice(0, 60), role };
            });

        if (typeof req.consumirQuotaIA === "function") {
            await req.consumirQuotaIA().catch(e => console.error("[IA] Erro ao debitar uso:", e));
        }

        res.status(200).json(parsedData);
    } catch (error) {
        console.error("[IA Vision] Erro ao analisar imagem:", error);
        res.status(500).json({ 
            erro: "Erro ao analisar imagem por IA.", 
            detalhe: error.message 
        });
    }
};
const gerarReceitaFoto = async (req, res) => {
    const { dishName, ingredientsList, diet, servings } = req.body;
    if (!dishName || !ingredientsList) {
        return res.status(400).json({ erro: "Nome do prato ou ingredientes ausentes." });
    }
    try {
        const restrictions = diet || "Nenhuma restrição";
        const portions = Number(servings) || 2;
        const detectedIngredients = Array.isArray(ingredientsList)
            ? ingredientsList.filter(item => item && item.role !== "finalização").map(item => String(item.name || item).trim()).filter(Boolean).slice(0, 12)
            : [];
        if (!detectedIngredients.length) {
            return res.status(400).json({ erro: "Nenhum ingrediente identificado para gerar a receita." });
        }

        const systemInstruction = `Você é o Chef Saboré IA, responsável por transformar uma identificação visual em uma receita caseira confiável.
Prato identificado: mantenha o mesmo tipo de preparo e a proteína identificada; não troque frango por camarão, linguiça ou outra proteína. Componentes enviados como finalização nunca são ingredientes da receita. Se o nome do prato e os componentes parecerem incompatíveis, use uma descrição genérica coerente e não invente uma proteína.
Respeite integralmente a restrição alimentar: ${restrictions}. Verifique cada ingrediente contra todas as restrições antes de responder. Ajuste quantidades e rendimento para exatamente ${portions} porções.
Liste quantidades e unidades realistas para cada ingrediente; use "a gosto" apenas para sal e temperos. Evite medidas vagas como "um pouco". Não inclua ingredientes redundantes nem itens incompatíveis com o prato.
O preparo deve ser seguro, executável e estar em ordem cronológica, com tempos, temperaturas e sinais de ponto quando necessários. Use técnica correta para a receita: bolos e massas são batidos, misturados e assados; molhos são preparados separadamente quando necessário; não atribua técnicas incompatíveis. Não invente forno para pratos que não precisam dele.
Retorne uma receita completa, mas concisa, com etapas claras e sem introdução promocional. Não use markdown, asteriscos ou blocos de código.
Responda somente com JSON válido e com exatamente estas chaves: time, servings, difficulty, diet, ingredients, steps.
Exemplo: {"time":40,"servings":2,"difficulty":"Médio","diet":"none","ingredients":["ingrediente"],"steps":["etapa"]}`;
        const userInstruction = `Crie a receita em português para o prato "${String(dishName).trim()}". Componentes comestíveis identificados: ${detectedIngredients.join(", ")}.`;
        const generatedContent = await generatePhotoRecipeContent(systemInstruction, userInstruction);
        const generatedJson = generatedContent.match(/\{[\s\S]*\}/);
        if (!generatedJson) {
            throw new Error("Nenhum objeto JSON encontrado na resposta da IA.");
        }
        if (typeof req.consumirQuotaIA === "function") {
            await req.consumirQuotaIA().catch(e => console.error("[IA] Erro ao debitar uso:", e));
        }
        return res.status(200).json(JSON.parse(generatedJson[0].replace(/,(\s*[\]}])/g, '$1')));


    } catch (error) {
        console.error("[IA Vision Recipe] Erro ao gerar receita a partir da foto:", error);
        res.status(500).json({ 
            erro: "Erro ao gerar receita por IA.", 
            detalhe: error.message 
        });
    }
};
module.exports = {
    gerar,
    analisarFoto,
    gerarReceitaFoto
};
