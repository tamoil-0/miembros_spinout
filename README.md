# Membresías SpinOut

Aplicación Vite independiente de IRF. La ruta / abre el panel de administración y /spinout/{uuid} consulta una membresía sin correo mediante get_spinout_member. Los QR siempre usan miembros.spinoutworld.org.

## Configuración

Usa Node 22 y npm ci. Crea .env.local con VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY. Configura ambas variables en Vercel. Usa exclusivamente la clave publicable. El panel requiere app_metadata.spinout_admin igual a true y las políticas RLS del proyecto SpinOut.

Ejecuta npm run dev. Sin variables, el servidor de desarrollo permite pruebas temporales en memoria. El build de producción exige configuración y autenticación para administrar.

## Uso

Inicia sesión, elige Nueva credencial, carga una foto y ajusta su encuadre. Escribe los datos y guarda antes de descargar. El número es permanente y sigue el patrón SO-AAAA-NNN-COM. Edita el estado desde Directorio para actualizar la consulta pública. La foto, la ciudad y el correo son opcionales. Sin foto se muestran iniciales.

El respaldo JSON permite importar registros nuevos conservando sus UUID. No sobrescribe duplicados. Excel, ZIP, JSON y las descargas privadas pueden contener datos personales. Guárdalos fuera de Git.

## Pruebas

- npm run build compila en dist.
- npm test usa Chrome, Python con PyMuPDF, OpenCV, NumPy, openpyxl y Pillow. Prueba el editor con registros temporales y decodifica QR de las descargas en test-output.
- npm run check después del build consulta permisos anónimos reales y un UUID inexistente. Simula una respuesta pública inactiva. No crea registros ni prueba el acceso del administrador.
- npm audit revisa dependencias.

La plantilla en public/base.png procede del PDF de SpinOut sin los datos variables. El ajuste de foto reutiliza el cálculo de cobertura del generador IRF. Las categorías se configuran en config.js. La plantilla y las validaciones actuales admiten solo Comunidad.
