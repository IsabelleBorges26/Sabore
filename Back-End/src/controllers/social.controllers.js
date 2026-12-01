const prisma = require("../data/prisma");
const { withDatabaseFallback, withDirectDatabaseFallback, supabaseRest } = require("../data/databaseFallback");

const runPrisma = (operation, label, options) => withDirectDatabaseFallback(operation, label, options);

const consultarRest = (tabela, select, filtros = {}, limite = 200, ordem) => {
    const params = new URLSearchParams({ select, ...filtros });
    if (limite) params.set("limit", String(limite));
    if (ordem) params.set("order", ordem);
    return supabaseRest(`${tabela}?${params}`);
};

const profileSelect = {
    id: true,
    nome: true,
    foto: true,
    plano: true,
    _count: {
        select: {
            receitas: { where: { publica: true, rascunho: false } },
            seguidores: true,
            seguindo: true
        }
    }
};

const formatarPerfil = (perfil, seguindoVoce = false) => ({
    id: perfil.id,
    nome: perfil.nome,
    foto: perfil.foto,
    plano: perfil.plano || "FREE",
    receitasPublicas: perfil._count?.receitas || 0,
    seguidores: perfil._count?.seguidores || 0,
    seguindo: perfil._count?.seguindo || 0,
    seguindoVoce: Boolean(seguindoVoce)
});

const listarPerfis = async (req, res) => {
    const usuarioId = req.usuario.id;
    try {
        const resultado = await withDatabaseFallback(
            async () => {
                const [perfis, seguindo] = await runPrisma((db) => Promise.all([
                    db.usuario.findMany({
                        where: { id: { not: usuarioId } },
                        select: profileSelect,
                        orderBy: { createdAt: "desc" }
                    }),
                    db.seguidor.findMany({
                        where: { seguidorId: usuarioId },
                        select: { seguidoId: true }
                    })
                ]), "listar perfis");
                const seguidos = new Set(seguindo.map(item => item.seguidoId));
                return perfis.map(perfil => formatarPerfil(perfil, seguidos.has(perfil.id)));
            },
            async () => {
                const [perfis, seguindo, receitas] = await Promise.all([
                    consultarRest("Usuario", "id,nome,foto,plano,createdAt", { id: `neq.${usuarioId}` }, 200, "createdAt.desc"),
                    consultarRest("Seguidor", "seguidoId", { seguidorId: `eq.${usuarioId}` }, 500),
                    consultarRest("Receita", "usuarioId", { publica: "eq.true", rascunho: "eq.false" }, 1000)
                ]);
                const seguidos = new Set((seguindo || []).map(item => item.seguidoId));
                const receitasPorUsuario = new Map();
                for (const r of receitas || []) {
                    receitasPorUsuario.set(r.usuarioId, (receitasPorUsuario.get(r.usuarioId) || 0) + 1);
                }
                return (perfis || []).map(p => ({
                    id: p.id,
                    nome: p.nome,
                    foto: p.foto,
                    plano: p.plano || "FREE",
                    receitasPublicas: receitasPorUsuario.get(p.id) || 0,
                    seguidores: 0,
                    seguindo: 0,
                    seguindoVoce: seguidos.has(p.id)
                }));
            },
            "listar perfis"
        );
        res.set("Cache-Control", "private, no-store");
        res.status(200).json(resultado);
    } catch (error) {
        res.status(500).json({ erro: "Erro ao carregar perfis da comunidade.", detalhe: error.message });
    }
};

const listarConexoes = async (req, res) => {
    const usuarioId = req.usuario.id;
    try {
        const resultado = await withDatabaseFallback(
            async () => {
                const [seguidores, seguindo] = await runPrisma((db) => Promise.all([
                    db.seguidor.findMany({
                        where: { seguidoId: usuarioId },
                        select: { createdAt: true, seguidor: { select: profileSelect } },
                        orderBy: { createdAt: "desc" }
                    }),
                    db.seguidor.findMany({
                        where: { seguidorId: usuarioId },
                        select: { createdAt: true, seguido: { select: profileSelect } },
                        orderBy: { createdAt: "desc" }
                    })
                ]), "listar conexões");
                const idsSeguindo = new Set(seguindo.map(item => item.seguido.id));
                return {
                    seguidores: seguidores.map(item => ({
                        ...formatarPerfil(item.seguidor, idsSeguindo.has(item.seguidor.id)),
                        desde: item.createdAt
                    })),
                    seguindo: seguindo.map(item => ({
                        ...formatarPerfil(item.seguido, true),
                        desde: item.createdAt
                    }))
                };
            },
            async () => {
                const [seguidores, seguindo] = await Promise.all([
                    consultarRest("Seguidor", "createdAt,seguidor:Usuario!Seguidor_seguidorId_fkey(id,nome,foto,plano)", { seguidoId: `eq.${usuarioId}` }, 500, "createdAt.desc"),
                    consultarRest("Seguidor", "createdAt,seguido:Usuario!Seguidor_seguidoId_fkey(id,nome,foto,plano)", { seguidorId: `eq.${usuarioId}` }, 500, "createdAt.desc")
                ]);
                const idsSeguindo = new Set((seguindo || []).map(item => item.seguido?.id).filter(Boolean));
                return {
                    seguidores: (seguidores || []).filter(i => i.seguidor).map(item => ({
                        ...formatarPerfil(item.seguidor, idsSeguindo.has(item.seguidor.id)),
                        desde: item.createdAt
                    })),
                    seguindo: (seguindo || []).filter(i => i.seguido).map(item => ({
                        ...formatarPerfil(item.seguido, true),
                        desde: item.createdAt
                    }))
                };
            },
            "listar conexões"
        );
        res.set("Cache-Control", "private, no-store");
        res.status(200).json(resultado);
    } catch (error) {
        res.status(500).json({ erro: "Erro ao carregar suas conexões.", detalhe: error.message });
    }
};

const detalharPerfil = async (req, res) => {
    const usuarioId = req.usuario.id;
    const perfilId = Number(req.params.usuarioId);
    if (!Number.isSafeInteger(perfilId) || perfilId <= 0) {
        return res.status(404).json({ erro: "Perfil não encontrado." });
    }
    try {
        const resultado = await withDatabaseFallback(
            async () => {
                const [perfil, relacao] = await runPrisma((db) => Promise.all([
                    db.usuario.findUnique({
                        where: { id: perfilId },
                        select: {
                            ...profileSelect,
                            receitas: {
                                where: { publica: true, rascunho: false },
                                orderBy: [{ publicadaEm: "desc" }, { createdAt: "desc" }],
                                take: 20,
                                select: {
                                    id: true,
                                    titulo: true,
                                    descricao: true,
                                    imagem: true,
                                    tempoPreparo: true,
                                    dificuldade: true,
                                    publicadaEm: true,
                                    createdAt: true,
                                    categorias: { select: { categoria: { select: { nome: true } } } },
                                    _count: { select: { favoritos: true, avaliacoes: true } }
                                }
                            }
                        }
                    }),
                    perfilId === usuarioId
                        ? Promise.resolve(null)
                        : db.seguidor.findUnique({
                            where: { seguidorId_seguidoId: { seguidorId: usuarioId, seguidoId: perfilId } },
                            select: { id: true }
                        })
                ]), "detalhar perfil");
                if (!perfil) return null;
                return {
                    ...formatarPerfil(perfil, Boolean(relacao)),
                    proprioPerfil: perfilId === usuarioId,
                    receitas: perfil.receitas.map(receita => ({
                        id: receita.id,
                        title: receita.titulo,
                        description: receita.descricao || "",
                        image: receita.imagem || null,
                        time: receita.tempoPreparo || 0,
                        difficulty: receita.dificuldade || "Fácil",
                        category: receita.categorias[0]?.categoria.nome || "Geral",
                        publishedAt: receita.publicadaEm || receita.createdAt,
                        likes: receita._count.favoritos,
                        avaliacoes: receita._count.avaliacoes
                    }))
                };
            },
            async () => {
                const [usuarios, seguidoresRows, seguindoRows, receitasRows] = await Promise.all([
                    consultarRest("Usuario", "id,nome,foto,plano", { id: `eq.${perfilId}` }, 1),
                    consultarRest("Seguidor", "id,seguidorId", { seguidoId: `eq.${perfilId}` }, 1000),
                    consultarRest("Seguidor", "id", { seguidorId: `eq.${perfilId}` }, 1000),
                    consultarRest("Receita", "id,titulo,descricao,imagem,tempoPreparo,dificuldade,publicadaEm,createdAt", {
                        usuarioId: `eq.${perfilId}`, publica: "eq.true", rascunho: "eq.false"
                    }, 20, "publicadaEm.desc")
                ]);
                const perfil = usuarios?.[0];
                if (!perfil) return null;
                const seguindoVoce = perfilId !== usuarioId && (seguidoresRows || []).some(s => s.seguidorId === usuarioId);
                return {
                    id: perfil.id,
                    nome: perfil.nome,
                    foto: perfil.foto,
                    plano: perfil.plano || "FREE",
                    receitasPublicas: (receitasRows || []).length,
                    seguidores: (seguidoresRows || []).length,
                    seguindo: (seguindoRows || []).length,
                    seguindoVoce,
                    proprioPerfil: perfilId === usuarioId,
                    receitas: (receitasRows || []).map(receita => ({
                        id: receita.id,
                        title: receita.titulo,
                        description: receita.descricao || "",
                        image: receita.imagem || null,
                        time: receita.tempoPreparo || 0,
                        difficulty: receita.dificuldade || "Fácil",
                        category: "Geral",
                        publishedAt: receita.publicadaEm || receita.createdAt,
                        likes: 0,
                        avaliacoes: 0
                    }))
                };
            },
            "detalhar perfil"
        );
        if (!resultado) return res.status(404).json({ erro: "Perfil não encontrado." });
        res.set("Cache-Control", "private, no-store");
        res.status(200).json(resultado);
    } catch (error) {
        res.status(500).json({ erro: "Erro ao carregar este perfil.", detalhe: error.message });
    }
};

const meuResumo = async (req, res) => {
    const usuarioId = req.usuario.id;
    try {
        const resumo = await withDatabaseFallback(
            async () => {
                const perfil = await runPrisma((db) => db.usuario.findUnique({
                    where: { id: usuarioId },
                    select: profileSelect
                }), "meu resumo social");
                return {
                    seguidores: perfil?._count.seguidores || 0,
                    seguindo: perfil?._count.seguindo || 0,
                    receitasPublicas: perfil?._count.receitas || 0
                };
            },
            async () => {
                const [seguidores, seguindo, receitas] = await Promise.all([
                    consultarRest("Seguidor", "id", { seguidoId: `eq.${usuarioId}` }, 1000),
                    consultarRest("Seguidor", "id", { seguidorId: `eq.${usuarioId}` }, 1000),
                    consultarRest("Receita", "id", { usuarioId: `eq.${usuarioId}`, publica: "eq.true", rascunho: "eq.false" }, 1000)
                ]);
                return {
                    seguidores: (seguidores || []).length,
                    seguindo: (seguindo || []).length,
                    receitasPublicas: (receitas || []).length
                };
            },
            "meu resumo social"
        );
        res.set("Cache-Control", "private, no-store");
        res.status(200).json(resumo);
    } catch (error) {
        res.status(500).json({ erro: "Erro ao carregar seu resumo social.", detalhe: error.message });
    }
};

const meusSeguidores = async (req, res) => {
    const usuarioId = req.usuario.id;
    try {
        const lista = await withDatabaseFallback(
            async () => {
                const seguidores = await runPrisma((db) => db.seguidor.findMany({
                    where: { seguidoId: usuarioId },
                    include: { seguidor: { select: { id: true, nome: true, foto: true, plano: true } } },
                    orderBy: { createdAt: "desc" }
                }), "meus seguidores");
                return seguidores.map(item => ({
                    id: item.seguidor.id,
                    nome: item.seguidor.nome,
                    foto: item.seguidor.foto,
                    plano: item.seguidor.plano || "FREE",
                    desde: item.createdAt
                }));
            },
            async () => {
                const rows = await consultarRest(
                    "Seguidor",
                    "createdAt,seguidor:Usuario!Seguidor_seguidorId_fkey(id,nome,foto,plano)",
                    { seguidoId: `eq.${usuarioId}` },
                    500,
                    "createdAt.desc"
                );
                return (rows || []).filter(i => i.seguidor).map(item => ({
                    id: item.seguidor.id,
                    nome: item.seguidor.nome,
                    foto: item.seguidor.foto,
                    plano: item.seguidor.plano || "FREE",
                    desde: item.createdAt
                }));
            },
            "meus seguidores"
        );
        res.set("Cache-Control", "private, no-store");
        res.status(200).json(lista);
    } catch (error) {
        res.status(500).json({ erro: "Erro ao carregar seguidores.", detalhe: error.message });
    }
};

const seguir = async (req, res) => {
    const seguidorId = req.usuario.id;
    const seguidoId = Number(req.params.usuarioId);
    if (!Number.isInteger(seguidoId) || seguidoId <= 0 || seguidoId === seguidorId) {
        return res.status(400).json({ erro: "Escolha outro usuário para seguir." });
    }
    try {
        const encontrado = await withDatabaseFallback(
            async () => {
                const usuario = await runPrisma((db) => db.usuario.findUnique({ where: { id: seguidoId }, select: { id: true } }), "verificar usuário", { write: true });
                if (!usuario) return false;
                await runPrisma((db) => db.seguidor.upsert({
                    where: { seguidorId_seguidoId: { seguidorId, seguidoId } },
                    update: {},
                    create: { seguidorId, seguidoId }
                }), "seguir usuário", { write: true });
                return true;
            },
            async () => {
                const usuarios = await consultarRest("Usuario", "id", { id: `eq.${seguidoId}` }, 1);
                if (!usuarios?.length) return false;
                await supabaseRest("Seguidor?on_conflict=seguidorId,seguidoId", {
                    method: "POST",
                    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
                    body: JSON.stringify({ seguidorId, seguidoId })
                });
                return true;
            },
            "seguir usuário"
        );
        if (!encontrado) return res.status(404).json({ erro: "Usuário não encontrado." });

        try {
            const { registrarSeguirUsuario } = require("../services/engajamento.service");
            await registrarSeguirUsuario(seguidorId, seguidoId);
        } catch (engErr) {
            console.error("[Engajamento] Erro ao pontuar seguidor:", engErr.message);
        }

        res.status(200).json({ seguindo: true });
    } catch (error) {
        res.status(500).json({ erro: "Não foi possível seguir este usuário.", detalhe: error.message });
    }
};

const meusSeguindo = async (req, res) => {
    const usuarioId = req.usuario.id;
    try {
        const lista = await withDatabaseFallback(
            async () => {
                const seguindo = await runPrisma((db) => db.seguidor.findMany({
                    where: { seguidorId: usuarioId },
                    include: {
                        seguido: {
                            select: {
                                id: true,
                                nome: true,
                                foto: true,
                                plano: true,
                                _count: { select: { receitas: { where: { publica: true, rascunho: false } } } }
                            }
                        }
                    },
                    orderBy: { createdAt: "desc" }
                }), "meus seguindo");
                return seguindo.map(item => ({
                    id: item.seguido.id,
                    nome: item.seguido.nome,
                    foto: item.seguido.foto,
                    plano: item.seguido.plano || "FREE",
                    receitasPublicas: item.seguido._count.receitas,
                    desde: item.createdAt
                }));
            },
            async () => {
                const rows = await consultarRest(
                    "Seguidor",
                    "createdAt,seguido:Usuario!Seguidor_seguidoId_fkey(id,nome,foto,plano)",
                    { seguidorId: `eq.${usuarioId}` },
                    500,
                    "createdAt.desc"
                );
                const validRows = (rows || []).filter(i => i.seguido);
                const ids = validRows.map(i => i.seguido.id);
                const receitasMap = new Map();
                if (ids.length) {
                    const receitas = await consultarRest("Receita", "usuarioId", {
                        usuarioId: `in.(${ids.join(",")})`,
                        publica: "eq.true",
                        rascunho: "eq.false"
                    }, 1000);
                    for (const r of receitas || []) {
                        receitasMap.set(r.usuarioId, (receitasMap.get(r.usuarioId) || 0) + 1);
                    }
                }
                return validRows.map(item => ({
                    id: item.seguido.id,
                    nome: item.seguido.nome,
                    foto: item.seguido.foto,
                    plano: item.seguido.plano || "FREE",
                    receitasPublicas: receitasMap.get(item.seguido.id) || 0,
                    desde: item.createdAt
                }));
            },
            "meus seguindo"
        );
        res.set("Cache-Control", "private, no-store");
        res.status(200).json(lista);
    } catch (error) {
        res.status(500).json({ erro: "Erro ao carregar quem você segue.", detalhe: error.message });
    }
};

const removerSeguidor = async (req, res) => {
    const meuId = req.usuario.id;
    const seguidorId = Number(req.params.seguidorId);
    if (!Number.isInteger(seguidorId) || seguidorId <= 0) {
        return res.status(400).json({ erro: "ID do seguidor inválido." });
    }
    try {
        await withDatabaseFallback(
            () => runPrisma((db) => db.seguidor.deleteMany({
                where: { seguidoId: meuId, seguidorId }
            }), "remover seguidor", { write: true }),
            () => supabaseRest(`Seguidor?seguidoId=eq.${meuId}&seguidorId=eq.${seguidorId}`, { method: "DELETE" }),
            "remover seguidor"
        );
        res.status(200).json({ removido: true });
    } catch (error) {
        res.status(500).json({ erro: "Não foi possível remover este seguidor.", detalhe: error.message });
    }
};

const deixarDeSeguir = async (req, res) => {
    const seguidorId = req.usuario.id;
    const seguidoId = Number(req.params.usuarioId);
    if (!Number.isInteger(seguidoId) || seguidoId <= 0) {
        return res.status(400).json({ erro: "Usuário inválido." });
    }
    try {
        await withDatabaseFallback(
            () => runPrisma((db) => db.seguidor.deleteMany({ where: { seguidorId, seguidoId } }), "deixar de seguir", { write: true }),
            () => supabaseRest(`Seguidor?seguidorId=eq.${seguidorId}&seguidoId=eq.${seguidoId}`, { method: "DELETE" }),
            "deixar de seguir"
        );
        res.status(200).json({ seguindo: false });
    } catch (error) {
        res.status(500).json({ erro: "Não foi possível deixar de seguir este usuário.", detalhe: error.message });
    }
};

// O feed usa atividades existentes; não exige uma nova tabela de notificações.
const listarNotificacoes = async (req, res) => {
    const usuarioId = req.usuario.id;
    const desde = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const pessoa = { id: true, nome: true, foto: true };
    const publicacao = { publica: true, rascunho: false, publicadaEm: { gte: desde } };
    const autor = {
        select: {
            ...pessoa,
            seguidores: { where: { seguidorId: usuarioId }, select: { createdAt: true }, take: 1 }
        }
    };
    const receita = {
        id: true, titulo: true, usuarioId: true, publicadaEm: true,
        usuario: autor
    };
    const interacao = {
        createdAt: { gte: desde },
        usuarioId: { not: usuarioId },
        receita: { usuarioId, publica: true, rascunho: false, publicadaEm: { not: null } }
    };
    const interacaoSelect = {
        id: true, createdAt: true, usuarioId: true, receitaId: true,
        usuario: { select: pessoa }, receita: { select: { titulo: true } }
    };

    const consultarRest = (tabela, select, filtros, limite = 40, ordem = "createdAt.desc") => {
        const query = new URLSearchParams({ select, ...filtros, limit: String(limite), order: ordem });
        return supabaseRest(`${tabela}?${query}`);
    };

    try {
        const [seguidores, publicacoes, favoritos, avaliacoes, sugestoes] = await withDatabaseFallback(
            () => Promise.all([
                prisma.seguidor.findMany({
                    where: { seguidoId: usuarioId, createdAt: { gte: desde } },
                    select: { id: true, createdAt: true, seguidorId: true, seguidor: { select: pessoa } },
                    orderBy: { createdAt: "desc" }, take: 40
                }),
                prisma.receita.findMany({
                    where: {
                        ...publicacao,
                        usuarioId: { not: usuarioId },
                        usuario: { seguidores: { some: { seguidorId: usuarioId } } }
                    },
                    select: receita, orderBy: { publicadaEm: "desc" }, take: 100
                }),
                prisma.favorito.findMany({
                    where: interacao, select: interacaoSelect, orderBy: { createdAt: "desc" }, take: 40
                }),
                prisma.avaliacao.findMany({
                    where: interacao, select: interacaoSelect, orderBy: { createdAt: "desc" }, take: 40
                }),
                prisma.receita.findMany({
                    where: { ...publicacao, usuarioId: { not: usuarioId } },
                    select: {
                        ...receita,
                        favoritos: { where: { usuarioId }, select: { id: true }, take: 1 }
                    },
                    orderBy: { publicadaEm: "desc" }, take: 30
                })
            ]),
            () => {
                const recentes = `gte.${desde.toISOString()}`;
                const receitaSelect = "id,titulo,usuarioId,publicadaEm";
                const usuarioSelect = "id,nome,foto";
                const seguidoresSelect = "seguidores:Seguidor!Seguidor_seguidoId_fkey(createdAt)";
                const interacaoRest = {
                    createdAt: recentes,
                    usuarioId: `neq.${usuarioId}`,
                    "receita.usuarioId": `eq.${usuarioId}`,
                    "receita.publica": "eq.true",
                    "receita.rascunho": "eq.false",
                    "receita.publicadaEm": "not.is.null"
                };
                const interacaoCampos = `id,createdAt,usuarioId,receitaId,usuario:Usuario(${usuarioSelect}),receita:Receita!inner(titulo)`;
                return Promise.all([
                    consultarRest("Seguidor", `id,createdAt,seguidorId,seguidor:Usuario!Seguidor_seguidorId_fkey(${usuarioSelect})`, {
                        seguidoId: `eq.${usuarioId}`, createdAt: recentes
                    }),
                    consultarRest("Receita", `${receitaSelect},usuario:Usuario!inner(${usuarioSelect},seguidores:Seguidor!Seguidor_seguidoId_fkey!inner(createdAt))`, {
                        publica: "eq.true", rascunho: "eq.false", publicadaEm: recentes,
                        usuarioId: `neq.${usuarioId}`, "usuario.seguidores.seguidorId": `eq.${usuarioId}`
                    }, 100, "publicadaEm.desc"),
                    consultarRest("Favorito", interacaoCampos, interacaoRest),
                    consultarRest("Avaliacao", interacaoCampos, interacaoRest),
                    consultarRest("Receita", `${receitaSelect},usuario:Usuario(${usuarioSelect},${seguidoresSelect}),favoritos:Favorito(id)`, {
                        publica: "eq.true", rascunho: "eq.false", publicadaEm: recentes,
                        usuarioId: `neq.${usuarioId}`, "usuario.seguidores.seguidorId": `eq.${usuarioId}`,
                        "favoritos.usuarioId": `eq.${usuarioId}`
                    }, 30, "publicadaEm.desc")
                ]);
            },
            "notificações"
        );

        const atividades = seguidores.map(item => ({
            id: `seguidor:${item.id}`, tipo: "seguidor", titulo: "Novo seguidor",
            texto: `${item.seguidor.nome} começou a seguir você.`,
            createdAt: item.createdAt, usuarioId: item.seguidorId, foto: item.seguidor.foto
        }));
        for (const item of publicacoes) {
            const inicio = item.usuario.seguidores[0]?.createdAt;
            if (!inicio || new Date(item.publicadaEm) < new Date(inicio)) continue;
            atividades.push({
                id: `receita:${item.id}`, tipo: "receita", titulo: "Nova receita",
                texto: `${item.usuario.nome} publicou ${item.titulo}.`,
                createdAt: item.publicadaEm, receitaId: item.id, usuarioId: item.usuarioId, foto: item.usuario.foto
            });
        }
        for (const [tipo, itens] of [["favorito", favoritos], ["avaliacao", avaliacoes]]) {
            for (const item of itens) {
                atividades.push({
                    id: `${tipo}:${item.id}`, tipo,
                    titulo: tipo === "favorito" ? "Sua receita foi favoritada" : "Nova avaliação",
                    texto: `${item.usuario.nome} ${tipo === "favorito" ? "favoritou" : "avaliou"} ${item.receita.titulo}.`,
                    createdAt: item.createdAt, receitaId: item.receitaId, usuarioId: item.usuarioId, foto: item.usuario.foto
                });
            }
        }
        const porData = (a, b) => new Date(b.createdAt) - new Date(a.createdAt) || a.id.localeCompare(b.id);
        // Notificações representam interações reais direcionadas ao usuário.
        // Não sugerir receitas aleatórias como se fossem atividades pessoais.
        const notificacoes = atividades.sort(porData).slice(0, 40);
        res.set("Cache-Control", "private, no-store");
        res.status(200).json(notificacoes.sort(porData));
    } catch (error) {
        console.error("[Social] Erro ao carregar notificações:", error.message);
        res.status(500).json({ erro: "Não foi possível carregar suas notificações. Tente novamente." });
    }
};

module.exports = {
    listarPerfis,
    meuResumo,
    meusSeguidores,
    meusSeguindo,
    removerSeguidor,
    listarConexoes,
    detalharPerfil,
    seguir,
    deixarDeSeguir,
    listarNotificacoes
};

