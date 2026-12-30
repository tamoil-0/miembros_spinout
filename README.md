# Membresías SpinOut

El sitio de miembros se sirve en `https://miembros.spinoutworld.org`. El generador de IRF está en un repositorio independiente.

- `/` y `/ver-mi-credencial` abren el buscador público.
- `/spinout/{código}`, por ejemplo `/spinout/SO-2026-009-COM`, muestra la credencial, su estado y las descargas sin correo. El QR y los enlaces usan la URL de `config.js`.
- `/spinout/{uuid}` es la dirección de los QR y enlaces antiguos. Sigue funcionando y cambia a la del código.
- La vista pública no enlaza al panel. Los administradores entran directamente a `/admin`.
- `/admin` requiere una sesión de Supabase y uno de estos roles en `app_metadata`:
  - `spinout_admin = true` permite ver, crear, importar y exportar.
  - `spinout_superadmin = true` permite además editar y eliminar.

El panel solo oculta los botones. Los permisos reales dependen de las políticas RLS de SpinOut, que deben limitar la lectura y el alta a los dos roles, y UPDATE y DELETE a `spinout_superadmin`. Tras cambiar un rol, la persona debe volver a iniciar sesión.

## Instalación y publicación

Usa Node 22 y `npm ci`. Configura `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` en `.env.local` y en Vercel. Usa solo la clave publicable. `npm run dev` inicia Vite. Sin configuración, únicamente el editor en desarrollo permite pruebas en memoria. En producción, sin configuración no se habilita el panel.

Antes de publicar, revisa la definición de `public.get_spinout_member(uuid)` y las restricciones de la tabla en el proyecto **SpinOut**. El esquema anterior no se incluye en este repositorio.

```sql
select pg_get_functiondef('public.get_spinout_member(uuid)'::regprocedure);
select conname, pg_get_constraintdef(oid)
from pg_constraint
where conrelid = 'public.spinout_members'::regclass and contype = 'c';
```

Aplica `supabase/lookup.sql` en el editor SQL de ese proyecto antes de desplegar el frontend. La migración necesita la tabla existente, la función de los QR con retorno JSON o JSONB y los roles de Supabase. Conserva los UUID. Añade la fecha opcional `expires_on`, limita la respuesta del QR a los campos públicos y crea la búsqueda y sus contadores privados. La transacción actualiza los dos CHECK originales de Comunidad para admitir también DIG, AI y AIP, comprobar que el código corresponda a la categoría y validar la fecha de vencimiento si existe. Mantiene el bloqueo de cambios de UUID y código.

No subas el PDF de referencia, credenciales personales, respaldos ni archivos de entorno. Vercel compila con `npm run build` y sirve `dist`. Las rutas de entrada y la cabecera noindex se configuran en `vercel.json`.

## Consultas públicas

La búsqueda usa `search_spinout_members` con POST. Admite el código completo sin espacios ni guiones. Por nombre devuelve como máximo cinco sugerencias con solo nombre y categoría. Al elegir o confirmar un nombre completo único devuelve un UUID. Cuando el nombre normalizado se repite, se requiere el código.

El servidor acepta hasta 30 búsquedas por minuto por dirección informada por el proxy de Supabase. Sin cabeceras de IP, la cuota es compartida. Los contadores usan hashes por minuto y se depuran con las siguientes búsquedas. No se guardan consultas. La página de una credencial resuelve el código con `search_spinout_members`, por lo que cuenta en esa cuota, y luego usa `get_spinout_member`. Los enlaces antiguos solo usan `get_spinout_member`.

## Administración

La lista de miembros es la pantalla inicial. Se busca por nombre, número o ciudad y se filtra por categoría y estado. Desde cada fila se ve la membresía como la ve el miembro y se copia su enlace. Un superadmin también puede editarla o eliminarla tras confirmar. Eliminar borra el registro y su QR deja de funcionar. Para suspenderla sin borrarla, usa el estado Inactiva. Al volver del editor se conservan la búsqueda y la posición.

Elige Nueva credencial, categoría y número con el formato SO-AAAA-NNN seguido del sufijo COM, DIG, AI o AIP. El número y la categoría quedan fijos al guardar. La foto, ciudad, fecha de vencimiento y correo son opcionales. Sin foto se muestran iniciales. Para encuadrarla, arrástrala dentro del círculo o usa las flechas del teclado. Una credencial vence tras el último día de vigencia en Lima. Sin fecha se conserva su estado registrado.

Alterna entre Vista privada y Vista del miembro. Las descargas individuales usan la vista elegida. El enlace del QR y las descargas solo están disponibles cuando no hay cambios sin guardar. El directorio permite editar el estado. Excel, ZIP, respaldo JSON y descargas privadas pueden contener información personal. La importación conserva UUID y rechaza números duplicados.

Las insignias `badge-*.webp` y `logo.webp` son recortes de esas mismas plantillas. Las cuatro plantillas e insignias en `public/cards/` proceden del PDF de referencia sin datos de ejemplo. La vista y las descargas usan el mismo dibujo en `card.js`.

## Pruebas

- `npm run local` abre el sitio completo en `http://127.0.0.1:5190/` con miembros ficticios en memoria. No lee `.env.local` ni se conecta a Supabase. El acceso local aparece en la terminal.
- `npm run build` compila el sitio.
- `npm test` prueba con ese mismo entorno ficticio el acceso, el editor, la lista, la búsqueda, las dos vistas, la exportación de PNG, PDF, Excel y ZIP y la lectura de QR. Requiere Chrome y Python con PyMuPDF, OpenCV, NumPy y openpyxl. Los archivos temporales se generan en `test-output/`.
- `npm run check` después del build verifica el bloqueo de lectura anónima real y un UUID inexistente. Las pruebas de búsqueda, estados y botones interceptan las consultas en el navegador. `SPINOUT_BUILD_DIR` permite comprobar otra carpeta de compilación.
- `psql -X -f supabase/test-lookup.sql` se ejecuta solo contra una base PostgreSQL local, vacía y desechable. Crea roles y un esquema mínimo, aplica la migración y revierte los registros de prueba. No se ejecuta en producción.