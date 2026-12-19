# Prototipo funcional: sistema de gestión de planta para una almazara

Este repositorio contiene el prototipo funcional del proyecto de la asignatura **Ingeniería de
Requisitos** (Universidad de Sevilla, curso 2026-2027), desarrollado con la cooperativa de aceite
La Purísima de Herrera (Sevilla). Se entrega como material opcional de la tercera entrega:
**20 de diciembre de 2026, 23:59**. Prioriza tener una versión desplegada pronto, porque el autor
tiene que validarla con el gerente de la cooperativa antes de esa hora.

## Material de partida (en `docs/` y `prototipo-ui/`)

- `docs/ERS.pdf`: Especificación de Requisitos del Sistema (MADEJA). Casos de uso CU-001 a CU-007,
  requisitos de información (RQI), reglas de negocio (REGN), requisitos funcionales (RQF) y no
  funcionales (RQNF).
- `docs/DAS.pdf`: Documento de Análisis del Sistema. Lo más importante para el código:
  - Sección 2: arquitectura lógica en tres capas (presentación, lógica de negocio, datos e integración).
  - Sección 3: modelo de clases (ENT-001 a ENT-029) y restricciones (REST).
  - Sección 4: diagramas de secuencia del sistema (DSS-001 a DSS-007), uno por caso de uso.
  - Sección 6: interfaz de servicios, con 23 operaciones (OPSIS-001 a OPSIS-023).
- `prototipo-ui/movil.html`: prototipo de interfaz para tablet y móvil (operarios, jefes y gerente en planta).
- `prototipo-ui/escritorio.html`: prototipo del panel de oficina del gerente.

**Los dos HTML ya funcionan con datos en memoria y fueron validados con el cliente. No los
reescribas desde cero ni cambies su aspecto: evoluciónalos.** Su diseño (Tailwind, componentes
estilo Material 3, botones de 48 px como mínimo) responde a requisitos de usabilidad (RQNF-004 y
RQNF-005).

## Qué le falta al prototipo de interfaz para ser un prototipo funcional

1. **Datos persistentes y compartidos.** Hoy cada HTML tiene su propio `appState` en memoria: los
   datos se pierden al recargar, y lo que se registra en el móvil no aparece en el panel de
   escritorio. Hace falta un único modelo de datos para las dos interfaces, guardado en
   `localStorage`. Añade también un botón discreto de "Restablecer datos de demostración".
2. **Lógica de negocio separada de la presentación.** Hoy las reglas están mezcladas con el código
   que pinta el DOM y duplicadas en los dos HTML. Muévelas a módulos de servicio que sigan la
   arquitectura del DAS (ver la tabla de módulos más abajo).
3. **Reglas de negocio completas, aplicadas en los servicios** y no en la interfaz (ver la lista de reglas).
4. **Modo sin conexión real (RQNF-001).** Hoy el botón "Offline" solo encola textos. Debe encolar las
   operaciones de servicio y aplicarlas al reconectar, y la aplicación debe ser una PWA instalable
   con manifest y service worker (RQNF-011).
5. **Despliegue público** en GitHub Pages y un README que permita a cualquiera entender y probar el proyecto.

## Stack y restricciones

- **Vite + JavaScript sin framework, con módulos ES.** Mantén el HTML y las clases de Tailwind
  existentes. Las funciones de los `onclick` pueden seguir existiendo: expónlas en `window` desde
  los módulos o sustituye los `onclick` por listeners, lo que sea menos arriesgado.
- **Dos páginas en Vite (multi-page):** `index.html` (móvil/tablet) y `gerencia.html` (escritorio),
  que importan los mismos módulos de `src/`.
- **Tailwind:** se puede mantener el CDN para no perder tiempo. Si sobra tiempo, migrar a Tailwind
  compilado con Vite, sin cambiar el aspecto.
- **Sin backend.** Toda la persistencia va en `localStorage`. El ERP y la Intranet de Oleoestepa se
  simulan con datos de prueba.
- **Despliegue:** GitHub Actions hacia GitHub Pages. Configura el `base` de Vite con el nombre del repositorio.
- **Tests (si da tiempo):** Vitest para las reglas de negocio de los servicios.

## Arquitectura: módulos de `src/`

Sigue la arquitectura lógica del DAS (sección 2) y la interfaz de servicios (sección 6). Usa como
nombre de cada función el de la operación OPSIS correspondiente cuando exista, para que la
trazabilidad con el DAS sea directa.

| Módulo | Paquete del DAS | Operaciones (sección 6) |
| --- | --- | --- |
| `servicios/registroProduccion.js` | Registro y seguimiento de la producción | IParametrosProceso: `validarLoteActivo`, `prevalidarParametros`, `guardarParametros`. ITolvas: `obtenerTolvasYRecepcionesSinAsignar`, `validarAsignacionTolva`, `ejecutarPlanificacionLote`, `obtenerTolvasConAceitunaPlanificada`, `obtenerLineasMolturacionLibres`, `prepararResumenVaciado`, `ejecutarVaciadoYCrearProceso`. IBodega: `obtenerDepositos`, `validarTrasvase`, `ejecutarTrasvase`, `procesarDatosExpedicion`, `firmarYGenerarAlbaran`, `confirmarSalidaExpedicion` |
| `servicios/gestionIncidencias.js` | Gestión de incidencias | `obtenerDatosFormularioIncidencia`, `prepararResumenIncidencia`, `registrarIncidencia`, `generarIncidenciaAutomatica` |
| `servicios/consultaTrazabilidad.js` | Consulta e informes de trazabilidad | `validarCodigo`, `obtenerTrazabilidad`, `generarInforme` |
| `servicios/usuarios.js` | Usuarios y control de acceso | inicio de sesión, identificación por PIN, roles (RQNF-013, RQNF-015) |
| `integracion/pasarelaERP.js` | Pasarela de lectura del ERP | Simula Cemawin y Trazamolino: datos de solo lectura (agricultores, parcelas, líneas, etc.) |
| `integracion/pasarelaOleoestepa.js` | Pasarela con Oleoestepa | `obtenerCaracterizacionYAnaliticas(qr)`, `enviarCaracterizacionDeposito(deposito)`, simuladas |
| `datos/persistencia.js` | Persistencia de datos propios | Carga y guarda el estado en `localStorage`, con versión de esquema |
| `datos/semilla.js` | — | Datos iniciales de demostración, unificados desde los dos HTML |
| `datos/colaSinConexion.js` | — | Cola de operaciones pendientes cuando no hay conexión (RQNF-001) |

Las capas de presentación (`index.html`, `gerencia.html` y su código de interfaz) solo llaman a los
servicios: nunca modifican el estado directamente.

**Decisión sobre recepciones:** el prototipo validado permite registrar recepciones desde la app
(MOCK-004), aunque en el sistema real vendrían de Cemawin (RQF-010). Mantén el registro como está
en el prototipo, guardado en la persistencia local, y documéntalo en el README como simplificación
del prototipo.

## Reglas de negocio que deben aplicar los servicios

- **REGN-001 / REST-002:** un lote de tolva es homogéneo en variedad, calidad y madurez, y nunca
  mezcla aceituna ecológica con API (producción integrada).
- **REGN-002:** las tolvas se vacían según el orden de molienda planificado.
- **REGN-004 / REST-008:** si la temperatura de la masa supera los 27 ºC, se resalta en rojo al
  prevalidar y, al guardar, se genera una incidencia automática de gravedad crítica.
- **REGN-007 / REST-004:** una línea no puede tener dos procesos de molturación activos a la vez.
  **Atención:** los datos de ejemplo del prototipo tienen dos procesos en curso en la Línea 1 a la
  vez, en fases distintas (uno batiendo y otro moliendo), como ocurre en una almazara real. Antes de
  aplicar la regla al pie de la letra, pregunta al autor si se interpreta como "un proceso por
  fase" en lugar de "un proceso por línea".
- **REGN-009 / REST-011:** no se trasvasa aceite ecológico a un depósito API ni al revés.
  Además, el origen y el destino deben ser distintos, el origen debe tener aceite suficiente y el
  destino debe tener sitio.
- **REGN-010 / REST-012:** una incidencia manual puede registrarse ya resuelta, con fecha de
  resolución. Una automática se registra siempre abierta. Un recurso (tolva, línea o depósito)
  solo puede tener una incidencia abierta a la vez; si ya la tiene, se avisa y se ofrece
  actualizarla o cerrarla. **El prototipo actual no lo comprueba.**
- **REGN-011 / REST-013:** cada incidencia genera una alerta para cada usuario activo, y siempre para
  el gerente. **El prototipo actual crea alertas para todos los usuarios, activos o no.**
- **RQF-002:** cada entrada, salida o trasvase de aceite actualiza la ocupación de los depósitos.
- **REGN-005 / REGN-006:** cada expedición queda asociada a sus depósitos de origen y cantidades, y
  no puede extraer más aceite del que hay.

## Prioridades (en este orden)

1. **Esqueleto y despliegue.** Proyecto Vite, los dos HTML como páginas, workflow de GitHub Pages.
   Objetivo: tener una URL pública lo antes posible, aunque todavía sea el prototipo tal cual.
2. **Datos compartidos y persistentes.** `semilla.js` + `persistencia.js`, usados por las dos páginas.
3. **Servicios de los tres casos de uso principales,** que deben funcionar de principio a fin:
   - **CU-001, registrar información de producción** (DSS-001): un operario de molino registra los
     parámetros de una fase. Con una temperatura de la masa superior a 27 ºC se crea una incidencia
     automática y alertas.
   - **CU-002, registrar incidencias** (DSS-002), con las reglas REGN-010 y REGN-011.
   - **CU-003, informe de trazabilidad** (DSS-003): el informe de un depósito muestra agricultores,
     recepciones, procesos con sus parámetros, incidencias y trasvases.
4. **Modo sin conexión real y PWA.**
5. **Pasar al resto de servicios** CU-004 (trasvase), CU-005 (expedición), CU-006 (planificar tolvas)
   y CU-007 (vaciado de tolva), que ya funcionan en el prototipo.
6. **README, capturas y tests.**

Haz un commit por cada paso que funcione, con mensajes en español.

## Guion de demostración (criterio de aceptación)

En el mismo navegador, sin recargar entre pasos y comprobando que sobrevive a una recarga al final:

1. En la página móvil, identifícate con el PIN 2211 (operario de molino), abre el proceso de la
   Línea 1 que está en el batido y registra una temperatura de la masa de 28 ºC. El valor se
   resalta en rojo y, al guardar, aparece una incidencia automática crítica con sus alertas.
2. Con el PIN 1111 (operario de patio), registra una incidencia manual en una tolva. Intenta registrar
   otra abierta en la misma tolva: el sistema avisa (REGN-010).
3. Abre `gerencia.html` en otra pestaña: el gerente ve las nuevas alertas e incidencias.
4. Completa las fases del proceso del paso 1, almacena su aceite en un depósito y genera el informe
   de trazabilidad de ese depósito: aparecen la temperatura registrada y la incidencia automática.
5. Activa el modo sin conexión, registra un parámetro, vuelve a conectar: la operación se aplica y el
   contador de pendientes vuelve a cero.
6. Recarga las dos páginas: todos los datos siguen ahí.

## Datos y publicación

- **Todos los datos son inventados.** No uses nombres de socios ni datos reales de la cooperativa.
- **Quita el logotipo enlazado desde `encrypted-tbn0.gstatic.com`** en los dos HTML. Sustitúyelo por
  un logotipo de texto o un SVG propio.
- **Lleva el nombre de la cooperativa y el dominio de correo a `src/config.js`.** Ahora los datos
  usan `@purisimaherrera.es`. El autor decidirá antes de publicar si mantiene el nombre real o lo
  anonimiza; por defecto, usa un dominio neutro como `@ejemplo.es`.

## README del repositorio

Debe incluir, en español:

- qué problema resuelve el prototipo y para quién;
- el enlace a la demo en GitHub Pages y los PIN de prueba de cada rol;
- capturas o un GIF;
- las simplificaciones del prototipo (sin backend, ERP simulado, datos en el navegador);
- una tabla de trazabilidad: caso de uso → pantallas (MOCK) → operaciones (OPSIS) → reglas (REGN);
- el contexto académico (asignatura de Ingeniería de Requisitos, metodología MADEJA, equipo IR-G3-BB-05)
  con los miembros del equipo como autores.

Tabla de trazabilidad de partida:

| Caso de uso | Pantallas | Operaciones | Reglas |
| --- | --- | --- | --- |
| CU-001 Registrar información de producción | MOCK-002, 007, 008, 009, 014 | OPSIS-001 a 003, OPSIS-020 | REGN-003, REGN-004, REGN-011 |
| CU-002 Registrar incidencias de producción | MOCK-011, 012, 013, 030 | OPSIS-017 a 019 | REGN-010, REGN-011 |
| CU-003 Obtener informe de trazabilidad | MOCK-021, 022 | OPSIS-021 a 023 | — |
| CU-004 Registrar trasvase de aceite | MOCK-021, 023 | OPSIS-011 a 013 | REGN-009, RQF-002 |
| CU-005 Expedición | MOCK-024, 025 | OPSIS-014 a 016 | REGN-005, REGN-006, RQF-002 |
| CU-006 Planificar tolvas | MOCK-004, 005, 006 | OPSIS-004 a 006 | REGN-001, REGN-002 |
| CU-007 Registrar vaciado de tolva | MOCK-006 | OPSIS-007 a 010 | REGN-002, REGN-007 |

## Cómo trabajar

- Antes de cambiar el comportamiento de una pantalla, lee el caso de uso en la ERS y su diagrama
  de secuencia en el DAS. Si el prototipo y los documentos no coinciden, **gana el prototipo
  validado**: anótalo en una sección "Diferencias con la documentación" del README en vez de cambiar
  la interfaz.
- Prueba cada cambio en el navegador con un ancho de móvil (390 px), uno de tablet (800 px) y uno de
  escritorio.
- No borres funcionalidad existente del prototipo aunque no esté en las prioridades.