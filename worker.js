// Cloudflare Worker. Kerak: KV (nomi DB), TOKEN (secret), SITE (muzey manzili)
const MAX = 8;
const CORS = { "Access-Control-Allow-Origin": "*" };

async function hash(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("").slice(0, 24);
}
const tg = (env, method, body) =>
  fetch(`https://api.telegram.org/bot${env.TOKEN}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
  }).then(r => r.json());

async function onMessage(m, env, origin) {
  if (m.chat.type !== "private") return;
  const id = await hash(m.chat.id + env.TOKEN);
  const say = (text, extra = {}) => tg(env, "sendMessage", { chat_id: m.chat.id, text, ...extra });
  const open = (mid) => ({ reply_markup: { inline_keyboard: [[{
    text: "🚪 Muzeyga kirish",
    web_app: { url: `${env.SITE}?id=${mid}&api=${encodeURIComponent(origin)}` } }]] } });
  const list = () => env.DB.list({ prefix: `p:${id}:` });

  if (m.photo) {
    if ((await list()).keys.length >= MAX) return say(`Eng ko‘pi ${MAX} ta surat.`);
    const [title = "Xotira", ...rest] = (m.caption || "Xotira").split("\n");
    await env.DB.put(`p:${id}:${String(m.message_id).padStart(12, "0")}`,
      JSON.stringify({ f: m.photo.at(-1).file_id, title, text: rest.join("\n") }));
    return say("Surat qo‘shildi ✅ Yana yuboring yoki /tayyor bosing.");
  }
  const [cmd, arg] = (m.text || "").split(" ");
  if (cmd === "/start" && arg) return say("Sizga sovg‘a bor 💝", open(arg));
  if (cmd === "/yangi") {
    for (const k of (await list()).keys) await env.DB.delete(k.name);
    return say("Muzey tozalandi. Yangi suratlarni yuboring.");
  }
  if (cmd === "/tayyor") {
    const me = await tg(env, "getMe", {});
    await say("Muzeyingiz tayyor (yangi suratlar 1 daqiqagacha kechikishi mumkin).", open(id));
    return say(`Sevganingizga shu havolani yuboring:\nhttps://t.me/${me.result.username}?start=${id}`);
  }
  return say(`O‘z muzeyingizni yasang 💝\n\n1. Surat yuboring (ko‘pi bilan ${MAX} ta).\n2. Izohning 1-qatori sarlavha, qolgani hikoya.\n3. /tayyor — havola olish.\n/yangi — tozalash.`);
}

export default {
  async fetch(req, env) {
    const { pathname, origin } = new URL(req.url);
    const secret = await hash("hook" + env.TOKEN);
    const [, route, id, mid] = pathname.split("/");

    if (route === "setup")
      return Response.json(await tg(env, "setWebhook", { url: origin + "/hook", secret_token: secret }));
    if (route === "hook") {
      if (req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== secret)
        return new Response("no", { status: 403 });
      const u = await req.json();
      if (u.message) await onMessage(u.message, env, origin);
      return new Response("ok");
    }
    if (route === "m") {
      const { keys } = await env.DB.list({ prefix: `p:${id}:` });
      const out = await Promise.all(keys.map(async k => {
        const p = await env.DB.get(k.name, "json");
        return p && { title: p.title, text: p.text, file: `${origin}/p/${id}/${k.name.split(":")[2]}` };
      }));
      return Response.json(out.filter(Boolean), { headers: CORS });
    }
    if (route === "p") {
      const p = await env.DB.get(`p:${id}:${mid}`, "json");
      if (!p) return new Response("yo‘q", { status: 404, headers: CORS });
      const f = await tg(env, "getFile", { file_id: p.f });
      const img = await fetch(`https://api.telegram.org/file/bot${env.TOKEN}/${f.result.file_path}`);
      return new Response(img.body, { headers: { ...CORS, "Content-Type": "image/jpeg" } });
    }
    return new Response("Muzey serveri ishlayapti");
  }
};
