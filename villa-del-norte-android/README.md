# Villa del Norte — Android (primer hito de conexión)

Proyecto Android nativo basado en la carpeta `LlamadasProyecto` compartida para este trabajo. Este primer hito configura una pantalla profesional de acceso y verifica el inicio de sesión en Supabase y la lectura del perfil de la persona autenticada. Aún no es la aplicación completa de encomiendas.

## Configurar Supabase localmente

1. Abre la carpeta `villa-del-norte-android` en Android Studio.
2. Espera a que Android Studio sincronice Gradle y cree `local.properties` con `sdk.dir`.
3. En la raíz del proyecto, abre `local.properties` y conserva la línea `sdk.dir` que creó Android Studio.
4. Añade debajo las líneas de `local.properties.example`, sustituyendo los valores por el **Project URL** y la **Publishable/anon key** de Supabase.
5. No copies aquí ni en la app la clave `secret` o `service_role`. No compartas `local.properties`.

`SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY` se inyectan en `BuildConfig`. `local.properties` está excluido del control de versiones.

## Primera cuenta

El proyecto Supabase debe tener las tablas y políticas RLS preparadas según el script ejecutado. El primer usuario de Supabase/Auth debe tener su perfil de `admin`.

## Ejecutar en un teléfono

Con Android Studio y Android SDK instalados, conecta un teléfono Android con depuración USB habilitada o inicia un emulador. Pulsa **Run** en Android Studio. La pantalla de inicio de sesión comprueba Auth y consulta `profiles` después de ingresar.

## Seguridad y límites de este hito

- Usa solo la clave pública `Publishable/anon`; las políticas RLS protegen los datos.
- No lleva una clave `service_role` en el APK.
- No se han integrado aún el formulario de encomiendas, la cámara/galería, los informes PDF, la administración de cuentas ni la sincronización de fotos.
- El APK no se compiló aquí: este entorno no dispone de JDK ni Android SDK. Debe abrirse y compilarse en Android Studio para verificarlo.
