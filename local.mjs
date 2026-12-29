// Entorno local con datos ficticios. Imita en memoria las llamadas de Supabase
// que usa el sitio, sin leer .env.local ni conectarse a producción.
import { createServer as createHttp } from "node:http";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { createServer } from "vite";

export const admin = { email: "admin@example.org", password: "local-spinout" };
export const superadmin = {
  email: "superadmin@example.org",
  password: "local-spinout",
};

const samples = [
  ["Ángela Núñez Prueba", "COM", "Lima, Perú", "ACTIVA", null],
  ["Luz Díaz Ficticia", "DIG", "Arequipa, Perú", "ACTIVA", "2099-12-31"],
  ["Bruno Ejemplo Salas", "AI", "Cusco, Perú", "INACTIVA", null],
  ["Sara Álvarez Demo", "AIP", null, "ACTIVA", "2026-01-31"],
  ["Mateo Ensayo Ríos", "COM", "Trujillo, Perú", "ACTIVA", null],
  ["Elena Muestra Paz", "DIG", "Bogotá, Colombia", "INACTIVA", null],
].map(([full_name, category, city, status, expires_on], i) => ({
  id: `00000000-0000-4000-8000-00000000000${i + 1}`,
  member_number: `SO-2026-90${i + 1}-${category}`,
  full_name,
  category,
  issued_on: "2026-01-02",
  expires_on,
  status,
  city,
  email: `prueba${i + 1}@example.org`,
  photo: null,
  created_at: `2026-01-02T0${i}:00:00Z`,
}));
const key = (t) =>
  t
    .trim()
    .replace(/\s+/g, " ")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

export function api({ seed = true, delay = 0 } = {}) {
  const members = seed ? structuredClone(samples) : [];
  const accounts = [
    [admin, { spinout_admin: true }],
    [superadmin, { spinout_admin: true, spinout_superadmin: true }],
  ].map(([login, app_metadata]) => {
    const user = {
      id: randomUUID(),
      aud: "authenticated",
      role: "authenticated",
      email: login.email,
      app_metadata,
      user_metadata: {},
    };
    const token = [{ alg: "HS256", typ: "JWT" }, { sub: user.id, exp: 4e9 }, {}]
      .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
      .join(".");
    return { login, user, token };
  });

  function check(m) {
    if (
      !/^SO-\d{4}-\d{3}-(COM|DIG|AI|AIP)$/.test(m.member_number) ||
      m.member_number.split("-")[3] !== m.category ||
      (m.expires_on && m.expires_on < m.issued_on)
    )
      return [400, { code: "23514", message: "violates check constraint" }];
    if (
      members.some((r) => r.id === m.id || r.member_number === m.member_number)
    )
      return [409, { code: "23505", message: "duplicate key value" }];
  }
  function search({ p_query, p_open }) {
    const code = p_query.toUpperCase().replace(/[\s-]/g, "");
    if (/^SO\d{7}(COM|DIG|AI|AIP)$/.test(code)) {
      const m = members.find((r) => r.member_number.replace(/-/g, "") === code);
      return m ? { id: m.id } : { suggestions: [] };
    }
    const q = key(p_query);
    if (q.replace(/[^a-z]/g, "").length < 3 || /\d/.test(q))
      return { suggestions: [] };
    const exact = members.filter((m) => key(m.full_name) === q);
    if (p_open && exact.length)
      return exact.length > 1 ? { duplicate: true } : { id: exact[0].id };
    return {
      suggestions: members
        .filter((m) => key(m.full_name).includes(q))
        .slice(0, 5)
        .map(({ full_name, category }) => ({ full_name, category })),
    };
  }
  function answer(req, url, body) {
    const path = url.pathname;
    if (path === "/auth/v1/token") {
      const { user, token } =
        accounts.find(
          ({ login }) =>
            login.email === body.email && login.password === body.password,
        ) || {};
      return user
        ? [
            200,
            {
              access_token: token,
              refresh_token: "local",
              token_type: "bearer",
              expires_in: 86400,
              user,
            },
          ]
        : [
            400,
            { error_code: "invalid_credentials", msg: "Invalid credentials" },
          ];
    }
    if (path === "/auth/v1/logout") return [204];
    const signed = accounts.find(
      ({ token }) => req.headers.authorization === "Bearer " + token,
    );
    if (path === "/auth/v1/user")
      return signed ? [200, signed.user] : [401, {}];
    if (path === "/rest/v1/rpc/search_spinout_members")
      return [200, search(body)];
    if (path === "/rest/v1/rpc/get_spinout_member") {
      const m = members.find((r) => r.id === body.p_id);
      if (!m) return [200, null];
      const { email, created_at, ...open } = m;
      return [200, open];
    }
    if (path !== "/rest/v1/spinout_members") return [404, {}];
    if (!signed) return [401, { code: "42501", message: "permission denied" }];
    if (req.method === "GET") {
      const from = +url.searchParams.get("offset");
      return [200, members.slice(from, from + +url.searchParams.get("limit"))];
    }
    if (req.method === "POST") {
      const batch = [body].flat();
      for (const m of batch) {
        const error = check(m);
        if (error) return error;
      }
      const created_at = new Date().toISOString();
      members.push(...batch.map((m) => ({ ...m, created_at })));
      return [201, batch.map(({ id }) => ({ id }))];
    }
    const id = url.searchParams.get("id")?.slice(3);
    // Como con RLS, sin permiso la acción no encuentra ninguna fila.
    const m =
      signed.user.app_metadata.spinout_superadmin &&
      members.find((r) => r.id === id);
    if (!m) return [200, []];
    if (req.method === "DELETE") {
      members.splice(members.indexOf(m), 1);
      return [200, [{ id }]];
    }
    Object.assign(m, body);
    return [200, [{ id }]];
  }
  return createHttp(async (req, res) => {
    let text = "";
    for await (const chunk of req.setEncoding("utf8")) text += chunk;
    const [status, data] =
      req.method === "OPTIONS"
        ? [204]
        : answer(
            req,
            new URL(req.url, "http://local"),
            text && JSON.parse(text),
          );
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    res.writeHead(status, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers":
        req.headers["access-control-request-headers"] || "*",
      "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE",
      "Content-Type": "application/json",
    });
    res.end(status === 204 ? undefined : JSON.stringify(data));
  });
}

export async function startLocal({ port, cacheDir, ...options } = {}) {
  const backend = api(options);
  await new Promise((resolve) => backend.listen(0, "127.0.0.1", resolve));
  const site = await createServer({
    configFile: false,
    envDir: false,
    cacheDir,
    logLevel: "warn",
    define: {
      "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(
        "http://127.0.0.1:" + backend.address().port,
      ),
      "import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY": '"local"',
    },
    server: { host: "127.0.0.1", port, strictPort: !!port },
  });
  await site.listen();
  return {
    url: site.resolvedUrls.local[0],
    async close() {
      await site.close();
      backend.close();
      backend.closeAllConnections();
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { url } = await startLocal({
    port: 5190,
    cacheDir: "test-output/.vite-local",
  });
  console.log(`Buscador  ${url}\nPanel     ${url}admin`);
  for (const { email, password } of [admin, superadmin])
    console.log(`Acceso    ${email} / ${password}`);
}
