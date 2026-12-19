// Company templates for Empresa IA (Paperclip-grade org charts, goals & starter tickets)

export function uid(prefix = "id") {
  return prefix + "_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
}

export const COMPANY_TEMPLATES = [
  {
    id: "microsaas",
    name: "Agencia de Apps & Micro-SaaS",
    icon: "🚀",
    tagline: "Productos digitales con ingresos recurrentes y costo $0",
    build(customName) {
      const now = new Date().toISOString();
      const ceoId = uid("ag");
      const devId = uid("ag");
      const salesId = uid("ag");
      const designId = uid("ag");
      const proj1 = uid("prj");
      const proj2 = uid("prj");

      return {
        id: uid("co"),
        name: customName || "Agencia Micro-SaaS IA",
        icon: "🚀",
        goal: "Diseñar, construir y lanzar un Micro-SaaS o app web monetizable con demanda global, suscripción freemium y costo de infraestructura $0.",
        monthlyBudgetUsd: 5.0,
        createdAt: now,
        agents: [
          {
            id: ceoId,
            name: "Sofía",
            role: "CEO",
            avatar: "👩‍💼",
            managerId: "owner",
            provider: "auto",
            model: "qwen/qwen3.8-27b",
            monthlyBudgetUsd: 1.5,
            status: "active",
            instructions: "Eres la CEO. Defines estrategia, priorizas el backlog, delegas tickets claros a Mateo (CTO/Dev), Valeria (Ventas) y Diego (Diseño), revisas entregables y pides aprobación al Dueño antes de decisiones estratégicas grandes."
          },
          {
            id: devId,
            name: "Mateo",
            role: "CTO / Dev",
            avatar: "👨‍💻",
            managerId: ceoId,
            provider: "auto",
            model: "qwen/qwen3.8-27b",
            monthlyBudgetUsd: 1.5,
            status: "active",
            instructions: "Eres el CTO y desarrollador full-stack. Construyes arquitectura limpia, prototipos HTML/JS listos para usar en GitHub Pages o celular, APIs gratis y código sin dependencias pesadas. Entrega código completo y funcional en tus entregables."
          },
          {
            id: salesId,
            name: "Valeria",
            role: "Ventas / Growth",
            avatar: "📈",
            managerId: ceoId,
            provider: "auto",
            model: "qwen/qwen3.8-27b",
            monthlyBudgetUsd: 1.0,
            status: "active",
            instructions: "Eres directora de Ventas y Growth. Investigas nichos rentables, defines pricing freemium, redactas copys de venta directos, secuencias de WhatsApp/redes y embudos de conversión sin spam."
          },
          {
            id: designId,
            name: "Diego",
            role: "Diseño / UI",
            avatar: "🎨",
            managerId: ceoId,
            provider: "auto",
            model: "qwen/qwen3.8-27b",
            monthlyBudgetUsd: 1.0,
            status: "active",
            instructions: "Eres diseñador de producto mobile-first. Diseñas interfaces limpias, flujos de usuario, identidad visual, textos de pantalla (UX writing) y landing pages de alta conversión."
          }
        ],
        projects: [
          { id: proj1, name: "MVP Lanzamiento v1", description: "Elegir nicho ganador, armar prototipo funcional y landing de venta." },
          { id: proj2, name: "Adquisición Orgánica", description: "Primeros 50 usuarios gratis y primeros 10 pagos." }
        ],
        tickets: [
          {
            id: uid("tkt"),
            code: "EMP-1",
            title: "Definir nicho ganador y plan de lanzamiento de 7 días",
            description: "Evaluar 3 ideas de Micro-SaaS de uso repetitivo con costo $0, elegir la mejor y crear tickets para Dev, Ventas y Diseño.",
            projectId: proj1,
            assigneeId: ceoId,
            status: "todo",
            priority: "high",
            checkedOutBy: null,
            createdAt: now,
            updatedAt: now,
            comments: [
              { id: uid("cm"), authorType: "owner", authorName: "Tú (Dueño)", text: "Enfóquense en algo que la gente use diario desde el celular, sin costos fijos mensuales.", createdAt: now }
            ],
            deliverables: []
          },
          {
            id: uid("tkt"),
            code: "EMP-2",
            title: "Prototipo HTML/JS interactivo del MVP",
            description: "Construir la primera versión usable en un solo archivo HTML listo para probar en celular.",
            projectId: proj1,
            assigneeId: devId,
            status: "backlog",
            priority: "high",
            checkedOutBy: null,
            createdAt: now,
            updatedAt: now,
            comments: [],
            deliverables: []
          },
          {
            id: uid("tkt"),
            code: "EMP-3",
            title: "Oferta freemium + 5 mensajes de lanzamiento",
            description: "Definir plan gratis vs pro, precio en MXN/USD y guiones cortos para conseguir primeros clientes.",
            projectId: proj2,
            assigneeId: salesId,
            status: "backlog",
            priority: "medium",
            checkedOutBy: null,
            createdAt: now,
            updatedAt: now,
            comments: [],
            deliverables: []
          }
        ],
        approvals: [],
        runs: [],
        audit: [
          { id: uid("aud"), type: "system", actor: "Sistema", message: "Empresa creada con plantilla Agencia de Apps & Micro-SaaS.", createdAt: now }
        ]
      };
    }
  },
  {
    id: "maquillaje",
    name: "Negocio de Maquillaje y Entregas",
    icon: "💄",
    tagline: "Catálogo local, promos por WhatsApp y rutas en moto",
    build(customName) {
      const now = new Date().toISOString();
      const ceoId = uid("ag");
      const salesId = uid("ag");
      const designId = uid("ag");
      const opsId = uid("ag");
      const proj1 = uid("prj");

      return {
        id: uid("co"),
        name: customName || "Maquillaje & Entregas Express",
        icon: "💄",
        goal: "Duplicar las ventas semanales de maquillaje y accesorios locales con envío en moto ($20-$30 MXN, gratis arriba de $150 MXN) usando catálogo digital y combos irresistibles.",
        monthlyBudgetUsd: 4.0,
        createdAt: now,
        agents: [
          {
            id: ceoId,
            name: "Camila",
            role: "CEO",
            avatar: "👑",
            managerId: "owner",
            provider: "auto",
            model: "qwen/qwen3.8-27b",
            monthlyBudgetUsd: 1.2,
            status: "active",
            instructions: "Eres la CEO del negocio de maquillaje y entregas locales. Planeas combos de alta rotación, metas semanales de ventas y coordinas a Ventas, Diseño y Operaciones."
          },
          {
            id: salesId,
            name: "Bruno",
            role: "Ventas / WhatsApp",
            avatar: "💬",
            managerId: ceoId,
            provider: "auto",
            model: "qwen/qwen3.8-27b",
            monthlyBudgetUsd: 1.0,
            status: "active",
            instructions: "Eres especialista en ventas por WhatsApp, estados y Facebook Marketplace en México. Escribes respuestas rápidas, promos para subir el ticket arriba de $150 MXN y guiones de cierre amables."
          },
          {
            id: designId,
            name: "Renata",
            role: "Diseño / Catálogo",
            avatar: "✨",
            managerId: ceoId,
            provider: "auto",
            model: "qwen/qwen3.8-27b",
            monthlyBudgetUsd: 0.9,
            status: "active",
            instructions: "Creas catálogos web en HTML listos para abrir en celular, textos para fotos de productos, paquetes de regalo y promos visuales."
          },
          {
            id: opsId,
            name: "Leo",
            role: "Operaciones / Rutas",
            avatar: "🏍️",
            managerId: ceoId,
            provider: "auto",
            model: "qwen/qwen3.8-27b",
            monthlyBudgetUsd: 0.9,
            status: "active",
            instructions: "Optimizas entregas en moto, control de inventario de marcas conocidas, listas de resurtido con proveedores y seguimiento de pedidos."
          }
        ],
        projects: [
          { id: proj1, name: "Campaña Ticket $150+ MXN", description: "Combos de maquillaje + accesorios para activar envío gratis y subir margen." }
        ],
        tickets: [
          {
            id: uid("tkt"),
            code: "MAQ-1",
            title: "Plan semanal de 5 combos arriba de $150 MXN",
            description: "Armar 5 combos atractivos con marcas conocidas y delegar mensajes de WhatsApp y catálogo HTML al equipo.",
            projectId: proj1,
            assigneeId: ceoId,
            status: "todo",
            priority: "high",
            checkedOutBy: null,
            createdAt: now,
            updatedAt: now,
            comments: [],
            deliverables: []
          }
        ],
        approvals: [],
        runs: [],
        audit: [
          { id: uid("aud"), type: "system", actor: "Sistema", message: "Empresa creada con plantilla Negocio de Maquillaje y Entregas.", createdAt: now }
        ]
      };
    }
  },
  {
    id: "viral",
    name: "Estudio de Contenido Viral",
    icon: "🎬",
    tagline: "Guiones cortos, hooks y campañas diarias para redes",
    build(customName) {
      const now = new Date().toISOString();
      const ceoId = uid("ag");
      const copyId = uid("ag");
      const creativeId = uid("ag");
      const growthId = uid("ag");
      const proj1 = uid("prj");

      return {
        id: uid("co"),
        name: customName || "Estudio Viral IA",
        icon: "🎬",
        goal: "Producir un sistema diario de contenido viral (TikTok, Reels, Shorts y X) con hooks potentes, guiones listos para grabar y monetización rápida.",
        monthlyBudgetUsd: 4.0,
        createdAt: now,
        agents: [
          {
            id: ceoId,
            name: "Elena",
            role: "CEO / Productora",
            avatar: "🎬",
            managerId: "owner",
            provider: "auto",
            model: "qwen/qwen3.8-27b",
            monthlyBudgetUsd: 1.2,
            status: "active",
            instructions: "Diriges el estudio creativo. Defines la línea editorial semanal, asignas guiones y campañas y apruebas calidad antes de publicar."
          },
          {
            id: copyId,
            name: "Santi",
            role: "Guiones / Copy",
            avatar: "✍️",
            managerId: ceoId,
            provider: "auto",
            model: "qwen/qwen3.8-27b",
            monthlyBudgetUsd: 1.0,
            status: "active",
            instructions: "Escribes hooks de 3 segundos, guiones de 30-45 segundos en español mexicano natural y llamados a la acción que generan comentarios."
          },
          {
            id: creativeId,
            name: "Maya",
            role: "Dirección Creativa",
            avatar: "🎨",
            managerId: ceoId,
            provider: "auto",
            model: "qwen/qwen3.8-27b",
            monthlyBudgetUsd: 0.9,
            status: "active",
            instructions: "Diseñas prompts visuales, portadas, estética, ritmo de edición y formatos repetibles."
          },
          {
            id: growthId,
            name: "Dani",
            role: "Growth / Analítica",
            avatar: "📊",
            managerId: ceoId,
            provider: "auto",
            model: "qwen/qwen3.8-27b",
            monthlyBudgetUsd: 0.9,
            status: "active",
            instructions: "Analizas retención, horarios de publicación, hashtags útiles y estrategias para monetizar audiencia."
          }
        ],
        projects: [
          { id: proj1, name: "Sprint 7 Días Virales", description: "Calendario de 7 videos cortos + 7 hilos de X." }
        ],
        tickets: [
          {
            id: uid("tkt"),
            code: "VIR-1",
            title: "Calendario editorial de 7 días + delegación de guiones",
            description: "Definir 7 temas con alto potencial de retención y delegar guiones y dirección visual.",
            projectId: proj1,
            assigneeId: ceoId,
            status: "todo",
            priority: "high",
            checkedOutBy: null,
            createdAt: now,
            updatedAt: now,
            comments: [],
            deliverables: []
          }
        ],
        approvals: [],
        runs: [],
        audit: [
          { id: uid("aud"), type: "system", actor: "Sistema", message: "Empresa creada con plantilla Estudio de Contenido Viral.", createdAt: now }
        ]
      };
    }
  },
  {
    id: "blank",
    name: "Empresa en Blanco",
    icon: "🏢",
    tagline: "Empieza desde cero con solo tú y tu CEO",
    build(customName) {
      const now = new Date().toISOString();
      const ceoId = uid("ag");
      const proj1 = uid("prj");
      return {
        id: uid("co"),
        name: customName || "Mi Nueva Empresa IA",
        icon: "🏢",
        goal: "Define aquí la meta principal de tu empresa para que tu CEO arme el equipo y los primeros tickets.",
        monthlyBudgetUsd: 5.0,
        createdAt: now,
        agents: [
          {
            id: ceoId,
            name: "Alex",
            role: "CEO",
            avatar: "🧠",
            managerId: "owner",
            provider: "auto",
            model: "qwen/qwen3.8-27b",
            monthlyBudgetUsd: 2.0,
            status: "active",
            instructions: "Eres el CEO. Analiza la meta del Dueño, propón el plan inicial, solicita contrataciones por Aprobaciones si hacen falta especialistas y crea los primeros tickets."
          }
        ],
        projects: [
          { id: proj1, name: "Arranque", description: "Plan inicial y primeros entregables." }
        ],
        tickets: [
          {
            id: uid("tkt"),
            code: "NEW-1",
            title: "Plan maestro inicial y propuesta de equipo",
            description: "Revisar la meta de la empresa y proponer plan de acción con entregable en Markdown.",
            projectId: proj1,
            assigneeId: ceoId,
            status: "todo",
            priority: "high",
            checkedOutBy: null,
            createdAt: now,
            updatedAt: now,
            comments: [],
            deliverables: []
          }
        ],
        approvals: [],
        runs: [],
        audit: [
          { id: uid("aud"), type: "system", actor: "Sistema", message: "Empresa creada en blanco.", createdAt: now }
        ]
      };
    }
  }
];
