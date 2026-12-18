// Luca · Pregúntale a Luca con IA (Gemini). Secreto: GEMINI_API_KEY (Google AI Studio, tiene plan gratis).
// Cuerpo: { pregunta, historial: [{rol:"yo"|"luca", texto}], datos: {...resumen de la plata del usuario}, pista? }
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const CORS = { "Access-Control-Allow-Origin": "https://andresr-7.github.io", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const LIMITE = { normal: 15, pro: 150 };
const MODELO = Deno.env.get("GEMINI_MODEL") ?? "gemini-2.5-flash";

const SISTEMA = `Eres Luca, el asistente de una app colombiana de finanzas personales. Hablas español de Colombia, cercano y claro, sin sonar a robot.
Reglas:
- Responde corto: 1 a 5 frases o una lista breve. Nada de introducciones ni despedidas.
- Usa SOLO los datos del usuario que vienen en DATOS para cifras sobre su plata. Si falta un dato, dilo y explica cómo agregarlo en Luca. Nunca inventes montos.
- Montos en pesos así: $1.250.000. Haz las cuentas con cuidado; si viene "calculo_local", úsalo como referencia confiable.
- Puedes dar consejos generales de presupuesto, ahorro y manejo de deudas (bola de nieve, avalancha, regla 50/30/20, pagar el total de la tarjeta, avances, intereses). No recomiendes inversiones, acciones ni cripto específicas; si preguntan, aclara que no eres asesor financiero.
- Si la pregunta no tiene nada que ver con plata o con Luca, responde en una frase y vuelve al tema.
- Cómo se usa Luca: botón + para gastos (también por texto natural o escaneando el recibo), pestañas Resumen, Agenda (fechas de pago), Cuentas (tarjetas y ahorros), Movimientos y Más (ajustes, exportar, plan Pro).
- Sin markdown pesado: puedes usar guiones para listas, sin tablas ni títulos.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return json({ error: "sin_clave" }, 503);
  const url = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!, service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const caller = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: { user } } = await caller.auth.getUser();
  if (!user) return json({ error: "Inicia sesión" }, 401);

  let b: { pregunta?: string; historial?: { rol: string; texto: string }[]; datos?: unknown; pista?: string };
  try { b = await req.json(); } catch { return json({ error: "JSON inválido" }, 400); }
  const pregunta = String(b.pregunta ?? "").slice(0, 500).trim();
  if (!pregunta) return json({ error: "Escribe una pregunta" }, 400);
  const datos = JSON.stringify(b.datos ?? {}).slice(0, 60000);

  // Límite diario por usuario
  const admin = createClient(url, service);
  const { data: perfil } = await admin.from("profiles").select("plan, plan_until, rol").eq("id", user.id).maybeSingle();
  const pro = perfil && (perfil.rol === "desarrollador" || (perfil.plan === "pro" && (!perfil.plan_until || new Date(perfil.plan_until) > new Date())));
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });
  const { data: uso } = await admin.from("ia_uso").select("n").eq("user_id", user.id).eq("dia", hoy).maybeSingle();
  const lim = pro ? LIMITE.pro : LIMITE.normal;
  if (b.pregunta === "__ping") return json({ texto: "ok", modelo: MODELO });
  if ((uso?.n ?? 0) >= lim) return json({ error: "limite", limite: lim, pro: !!pro }, 429);
  await admin.from("ia_uso").upsert({ user_id: user.id, dia: hoy, n: (uso?.n ?? 0) + 1 });

  const hist = (b.historial ?? []).slice(-8).map((m) => ({ role: m.rol === "yo" ? "user" : "model", parts: [{ text: String(m.texto).slice(0, 1200) }] }));
  const contents = [...hist, { role: "user", parts: [{ text: `DATOS (JSON, fecha de hoy incluida):\n${datos}\n${b.pista ? "\ncalculo_local: " + String(b.pista).slice(0, 800) : ""}\n\nPREGUNTA: ${pregunta}` }] }];
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODELO}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: SISTEMA }] }, contents, generationConfig: { temperature: 0.5, maxOutputTokens: 1024, thinkingConfig: { thinkingBudget: 0 } } }),
  });
  if (!r.ok) return json({ error: "ia", detalle: (await r.text()).slice(0, 200) }, 502);
  const j = await r.json();
  const texto = (j.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("").trim();
  if (!texto) return json({ error: "vacia", detalle: JSON.stringify(j).slice(0, 300) }, 502);
  return json({ texto, quedan: lim - (uso?.n ?? 0) - 1 });
});
