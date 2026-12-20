# Prototipo funcional · Gestión de planta de una almazara

[![Despliegue en GitHub Pages](https://github.com/Cinatik/IR2627-G3-BB-05-PrototipoFuncional/actions/workflows/pages.yml/badge.svg)](https://github.com/Cinatik/IR2627-G3-BB-05-PrototipoFuncional/actions/workflows/pages.yml)

Prototipo funcional del sistema de gestión de planta de la almazara de la cooperativa
**La Purísima de Herrera** (Sevilla). Lo ha desarrollado el equipo **IR-G3-BB-05** en la asignatura
**Ingeniería de Requisitos** de la Universidad de Sevilla, curso 2026-2027.

- **Planta (móvil y tablet):** <https://cinatik.github.io/IR2627-G3-BB-05-PrototipoFuncional/>
- **Oficina del gerente:** <https://cinatik.github.io/IR2627-G3-BB-05-PrototipoFuncional/gerencia.html>

## Qué resuelve y para quién

Durante la campaña, la almazara tiene que registrar lo que pasa en la planta: la aceituna que entra,
en qué tolva se descarga, cómo va cada proceso de molturación y sus parámetros, las incidencias, el
aceite que se guarda en cada depósito, los trasvases y las expediciones de cisternas. Con todo eso
tiene que poder reconstruir la **trazabilidad** del aceite de un depósito: de qué agricultores y
parcelas viene y qué le pasó por el camino. Hoy una parte de esa información está en el ERP de la
cooperativa (Cemawin y Trazamolino), pero muchos datos del proceso, como temperaturas, tiempos de
batido o dosis de talco, y las incidencias se apuntan en papel en la planta. El gerente los tiene que
teclear a mano al final de la jornada, lo que retrasa la trazabilidad y facilita los errores.

El sistema lo usan tres perfiles:

- **Personal de patio** (operarios y jefe): recepciones de aceituna, planificación y vaciado de tolvas.
- **Personal de molino** (operarios y jefa): procesos de molturación y sus parámetros por fase.
- **Gerente**: todo lo anterior y, desde la oficina, la bodega (trasvases y expediciones), la
  trazabilidad, las alertas e incidencias y los usuarios.

Este repositorio convierte el prototipo de interfaz que se validó con la cooperativa en una aplicación
que funciona de verdad. Las dos interfaces comparten un único modelo de datos que se conserva al
recargar. La lógica de negocio está en servicios que siguen la arquitectura del Documento de Análisis
del Sistema (DAS) y aplican sus reglas de negocio. La aplicación sigue funcionando sin conexión y se
puede instalar como PWA.

## Probar la demo

No hace falta instalar nada: basta con abrir los enlaces de arriba. Los formularios de entrada ya
vienen rellenos con los datos de prueba.

En la **página de planta**, «Entrar» lleva a la identificación por PIN. Se puede teclear el PIN o
usar los botones de la parte inferior de esa pantalla, que entran directamente con cada rol:

| PIN | Usuario | Rol | Qué puede hacer |
| --- | --- | --- | --- |
| 1111 | Carlos Mendoza | Operario de patio | Recepciones, planificación y vaciado de tolvas, incidencias |
| 1122 | Francisco Gómez | Jefe de patio | Lo mismo que el operario de patio |
| 2211 | Elena Vargas | Operaria de molino | Procesos de molturación y sus parámetros, incidencias; consulta las tolvas |
| 2222 | Noelia Morales | Jefa de molino | Lo mismo que la operaria de molino |
| 3333 | Antonio Herrera | Gerente | Todo lo anterior, y además depósitos, trazabilidad, trasvases, expediciones y usuarios |

Todos reciben las alertas en «Alertas» y gestionan su perfil en «Perfil». Para cambiar de usuario en la
tablet, cierra la sesión desde «Perfil» y vuelve a entrar con otro PIN.

En la **página de oficina** se entra como gerente con `antonio@ejemplo.es` y la contraseña
`purisima2026`. La oficina es solo para el gerente.

Los datos se guardan en el navegador. Si se abren las dos páginas en pestañas del mismo navegador,
lo que se registra en una aparece en la otra. Para volver a los datos de ejemplo, usa el botón de
**restablecer datos de demostración**: el icono ↺ de la barra superior en la página de planta o
«Restablecer datos» en la cabecera de la oficina.

La barra oscura de la página de planta no forma parte de la aplicación: sirve para la demostración.
Tiene el botón **Online / Offline (Local)**, que simula una caída del Wi-Fi de la planta, y un
selector para saltar a cualquier pantalla del prototipo.

### Guion de demostración (unos 5 minutos)

Todo en el mismo navegador, sin recargar entre pasos:

1. En la página de planta, entra con el **PIN 2211** (operaria de molino). En «Procesos de
   molturación», abre **PROC-042**, de la Línea 1, que está en el batido, y escribe una temperatura de
   la masa de **28 ºC**. El campo se pone en rojo. Al guardar se crea una **incidencia automática
   crítica** y una alerta para cada usuario activo y para el gerente.
2. Cierra la sesión desde «Perfil» y entra con el **PIN 1111** (operario de patio). Registra una
   incidencia en la **Tolva 1** y luego intenta registrar otra en la misma tolva: el sistema avisa de
   que ya tiene una abierta y ofrece actualizarla o cerrarla (REGN-010).
3. Abre la página de oficina en otra pestaña: el gerente ve las alertas y las incidencias nuevas.
4. En la planta, vuelve a entrar con el PIN 2211 y abre PROC-042. Corrige la temperatura con «Editar»
   (por ejemplo, a 26 ºC; la lectura de 28 ºC se queda en el histórico), termina el batido y completa
   las fases siguientes. Después, en «Almacenar aceite y alperujo», guarda el aceite en **DEP-03**,
   indica que el alperujo «No se hace» y finaliza el proceso. En la oficina, abre «Depósitos», elige
   DEP-03 y pulsa «Informe de trazabilidad»: aparecen la lectura de 28 ºC, en rojo, y la incidencia
   automática.
5. En la planta, abre PROC-043, también de la Línea 1: termina su molienda y empieza el batido. Pulsa
   **Online** para pasar a sin conexión y anota la temperatura de la masa. Aparece el contador
   «1 pend.». Vuelve a pulsar para conectar: la operación se aplica y el contador vuelve a cero.
6. Recarga las dos páginas: todos los datos siguen ahí.

El test `tests/guionDemostracion.test.js` recorre estos seis pasos con los servicios.

## Capturas

| Identificación por PIN | 28 ºC en rojo al prevalidar | Alerta crítica automática |
| --- | --- | --- |
| <img src="docs/capturas/movil-pin.png" width="250" alt="Pantalla de identificación por PIN con los botones de cada rol"> | <img src="docs/capturas/movil-temperatura.png" width="250" alt="Batido de PROC-042 con una temperatura de la masa de 28 ºC resaltada en rojo"> | <img src="docs/capturas/movil-alertas.png" width="250" alt="Alertas de la operaria de molino con la alerta crítica de temperatura"> |

| Aviso de REGN-010 | Orden de molienda de las tolvas | Registro sin conexión |
| --- | --- | --- |
| <img src="docs/capturas/movil-regn010.png" width="250" alt="Aviso de que la Tolva 1 ya tiene una incidencia abierta, con las opciones de actualizarla o cerrarla"> | <img src="docs/capturas/movil-tolvas.png" width="250" alt="Estado de las tolvas con el número de cada una en el orden de molienda"> | <img src="docs/capturas/movil-sin-conexion.png" width="250" alt="Proceso con un parámetro guardado sin conexión y el contador de una operación pendiente"> |

| Panel del gerente | Informe de trazabilidad de DEP-03 |
| --- | --- |
| <img src="docs/capturas/gerencia-panel.png" alt="Panel general de gerencia con las alertas e incidencias pendientes y la ocupación de la bodega"> | <img src="docs/capturas/gerencia-informe.png" alt="Informe de trazabilidad de DEP-03 con la lectura de 28 ºC en rojo y la incidencia automática"> |

| Trasvase con el aviso de REGN-009 | Expedición firmada y su albarán |
| --- | --- |
| <img src="docs/capturas/gerencia-trasvase.png" alt="Trasvase de DEP-01 a DEP-04 bloqueado porque mezclaría aceite API con ecológico"> | <img src="docs/capturas/gerencia-expedicion.png" alt="Expedición EXP-2026-04 firmada por el transportista con su albarán digital"> |

## Trazabilidad con la ERS y el DAS

Cada función de los servicios se llama como la operación del DAS (OPSIS) que implementa.

| Caso de uso | Pantallas | Operaciones | Funciones en `src/servicios/` | Reglas |
| --- | --- | --- | --- | --- |
| CU-001 Registrar información de producción | MOCK-002, 007, 008, 009, 014 | OPSIS-001 a 003, OPSIS-020 | `validarLoteActivo`, `prevalidarParametros`, `guardarParametros`, `generarIncidenciaAutomatica` | REGN-003, REGN-004, REGN-007, REGN-008, REGN-011 |
| CU-002 Registrar incidencias de producción | MOCK-011, 012, 013, 030 | OPSIS-017 a 019 | `obtenerDatosFormularioIncidencia`, `prepararResumenIncidencia`, `registrarIncidencia` | REGN-010, REGN-011 |
| CU-003 Obtener informe de trazabilidad | MOCK-021, 022 | OPSIS-021 a 023 | `validarCodigo`, `obtenerTrazabilidad`, `generarInforme` | — |
| CU-004 Registrar trasvase de aceite | MOCK-021, 023 | OPSIS-011 a 013 | `obtenerDepositos`, `validarTrasvase`, `ejecutarTrasvase` | REGN-009, RQF-002 |
| CU-005 Expedición | MOCK-024, 025 | OPSIS-014 a 016 | `procesarDatosExpedicion`, `firmarYGenerarAlbaran`, `confirmarSalidaExpedicion` | REGN-005, REGN-006, RQF-002 |
| CU-006 Planificar tolvas | MOCK-004, 005, 006 | OPSIS-004 a 006 | `obtenerTolvasYRecepcionesSinAsignar`, `validarAsignacionTolva`, `ejecutarPlanificacionLote` | REGN-001, REGN-002 |
| CU-007 Registrar vaciado de tolva | MOCK-006 | OPSIS-007 a 010 | `obtenerTolvasConAceitunaPlanificada`, `obtenerLineasMolturacionLibres`, `prepararResumenVaciado`, `ejecutarVaciadoYCrearProceso` | REGN-002, REGN-007 |

Los tests de cada caso de uso están en `tests/`: CU-001 en `registroProduccion.test.js` y
`guionDemostracion.test.js`, CU-002 en `gestionIncidencias.test.js`, CU-003 en
`consultaTrazabilidad.test.js` y CU-004 a CU-007 en `tolvasYBodega.test.js`.

Las pantallas de CU-001, CU-006 y CU-007 están en la página de planta. Las de CU-003, CU-004 y CU-005
están en la oficina y, para el gerente, también en la planta. Las de CU-002 están en las dos.

### Reglas de negocio

Las reglas se comprueban en los servicios, no en la interfaz, así que valen igual desde la tablet,
desde la oficina y al aplicar las operaciones que se hicieron sin conexión.

- **REGN-001 / REST-002.** Un lote de tolva es homogéneo en variedad, calidad y madurez y no mezcla
  aceituna ecológica con API. Si la recepción no cabe entera en la tolva, se propone repartirla entre
  las tolvas compatibles.
- **REGN-002.** Las tolvas se vacían por orden de llegada de su aceituna. Cada tolva muestra su puesto
  («1º a moler»). Vaciar otra antes pide confirmación y queda anotado en el proceso.
- **REGN-003.** En el batido se registra si se añade talco y cuántos kilos. El ERS no fija un valor de
  referencia, así que no se valida una cantidad.
- **REGN-004 / REST-008.** Una temperatura de la masa por encima de 27 ºC se resalta en rojo al
  escribirla y, al guardar, genera una incidencia automática crítica. El batido no se puede terminar
  mientras la última lectura supere el límite.
- **REGN-005 / REGN-006.** Cada expedición guarda sus depósitos de origen y cantidades. No se puede
  sacar más aceite del que hay: se comprueba al registrarla y otra vez al salir la cisterna, que es
  cuando se descuenta.
- **REGN-007 / REST-004.** Una línea no tiene dos procesos en la misma fase a la vez (ver
  «Diferencias con la documentación»).
- **REGN-008.** El lote de aceite solo se crea después de la decantación, y el de alperujo después de
  su centrifugado.
- **REGN-009 / REST-011.** No se trasvasa aceite ecológico a un depósito API ni al revés. Además, el
  origen y el destino deben ser distintos, el origen debe tener aceite suficiente y el destino, sitio.
- **REGN-010 / REST-012.** Una incidencia manual puede registrarse ya resuelta. Una automática se
  registra siempre abierta. Un recurso (tolva, línea o depósito) solo puede tener una incidencia
  abierta: si ya la tiene, se avisa y se ofrece actualizarla o cerrarla y registrar la nueva.
- **REGN-011 / REST-013.** Cada incidencia genera una alerta para cada usuario activo y siempre para el
  gerente. Identificarse con el PIN activa al usuario y desactiva al anterior de esa tablet; cerrar
  sesión también lo desactiva.
- **RQF-002.** Guardar aceite, trasvasarlo o expedirlo actualiza la ocupación de los depósitos.

### Requisitos no funcionales

| Requisito | Cómo lo cubre el prototipo |
| --- | --- |
| RQNF-001 Tolerancia a fallos | Sin conexión, cada operación se guarda en una cola del dispositivo y se aplica al reconectar, en orden y con la hora en que se hizo. |
| RQNF-004 «Dos toques» y RQNF-005 Diseño industrial | Se mantiene el diseño validado con el cliente, que responde a estos dos requisitos: cada rol tiene sus acciones a mano en su panel, con botones de 48 px como mínimo y alto contraste. |
| RQNF-010 Generación de informes (menos de 5 s) | El informe se calcula en el propio navegador. En las pruebas tarda menos de un milisegundo, sin contar el dibujo en pantalla. |
| RQNF-011 Multiplataforma | Las dos páginas son PWA instalables, con manifest y service worker, y abren sin conexión. |
| RQNF-012 Adaptabilidad de pantalla | Probado a 390 px (móvil), 800 px (tablet) y 1280 px (escritorio). |
| RQNF-013 Autenticación móvil | Identificación con un PIN de 4 dígitos, distinto para cada usuario. |
| RQNF-015 Control de roles | Cada servicio comprueba el rol antes de modificar nada: los operarios solo registran datos de su área y solo el gerente gestiona la bodega y los usuarios. |

## Arquitectura

El código sigue las tres capas de la arquitectura lógica del DAS (sección 2). La interfaz solo llama
a los servicios: nunca modifica los datos directamente.

```text
Presentación          index.html + src/interfaz/movil.js       gerencia.html + src/interfaz/gerencia.js
                      (comun.js y componentes.js, compartidos por las dos)
                                     │  llaman a los servicios a través del modo sin conexión
Lógica de negocio     src/servicios/  registroProduccion · gestionIncidencias · consultaTrazabilidad · usuarios
                                     │
Datos e integración   src/datos/       persistencia · semilla · colaSinConexion
                      src/integracion/ pasarelaERP (Cemawin y Trazamolino) · pasarelaOleoestepa
```

| Módulo | Paquete del DAS | Contenido |
| --- | --- | --- |
| `servicios/registroProduccion.js` | Registro y seguimiento de la producción | IParametrosProceso, ITolvas e IBodega (OPSIS-001 a 016), recepciones y fases de los procesos |
| `servicios/gestionIncidencias.js` | Gestión de incidencias | OPSIS-017 a 020 y alertas |
| `servicios/consultaTrazabilidad.js` | Consulta e informes de trazabilidad | OPSIS-021 a 023 |
| `servicios/usuarios.js` | Usuarios y control de acceso | Inicio de sesión, PIN, roles y permisos, gestión de usuarios |
| `servicios/modoSinConexion.js` y `servicios/operaciones.js` | — | Ejecuta cada operación al momento o la deja en la cola si no hay conexión |
| `servicios/nucleo.js` | — | Acceso a los datos, reloj y guardado, comunes a los servicios |
| `integracion/pasarelaERP.js` | Pasarela de lectura del ERP | Cemawin y Trazamolino simulados: solo lectura |
| `integracion/pasarelaOleoestepa.js` | Pasarela con Oleoestepa | Caracterización y analíticas por código QR, simuladas |
| `datos/persistencia.js` | Persistencia de datos propios | Guarda los datos en `localStorage` con versión de esquema y recoge los cambios hechos en otras pestañas |
| `datos/semilla.js` | — | Datos de demostración, unificados desde los dos prototipos |
| `datos/colaSinConexion.js` | — | Cola de operaciones pendientes de cada dispositivo |

## Modo sin conexión y PWA

**Sin conexión (RQNF-001).** Cuando el dispositivo pierde la red, o se pulsa el botón «Online», la
aplicación pasa a trabajar en local. Cada operación (un parámetro, una incidencia, un trasvase…) se
comprueba igual que con conexión y se guarda en la cola del dispositivo. Mientras tanto, la pantalla
muestra los datos con esos cambios aplicados y un contador de pendientes. Al reconectar, las operaciones
se aplican en orden con la hora en que se hicieron. Si alguna ya no se puede aplicar, por ejemplo
porque otro usuario la hizo imposible, se avisa de cuál y por qué. La cola sobrevive a una recarga de
la página.

**PWA (RQNF-011).** Las dos páginas se pueden instalar como aplicaciones: «La Purísima de Herrera ·
Planta» y «La Purísima de Herrera · Gerencia». En Chrome o Edge, el botón de instalar aparece en la
barra de direcciones. En Android se usa «Añadir a pantalla de inicio» y en el iPhone, «Compartir →
Añadir a pantalla de inicio». Tras la primera visita, las dos páginas abren aunque no haya red.

## Simplificaciones del prototipo

- **Sin servidor.** Todos los datos se guardan en el `localStorage` del navegador. Las pestañas del
  mismo navegador comparten los datos; dos dispositivos o dos navegadores distintos no.
- **ERP e Intranet simulados.** Cemawin, Trazamolino y la Intranet de Oleoestepa son módulos que
  responden con los datos de demostración. Los tests simulan también que no respondan: si el ERP falla,
  el informe de trazabilidad se genera solo con los datos propios y un aviso.
- **Recepciones y agricultores desde la app.** El prototipo validado permite registrar recepciones
  (MOCK-004) y dar de alta agricultores. En el sistema real vendrían de Cemawin (RQF-010 y RQF-011).
- **Acceso de demostración.** En la tablet no se comprueba la contraseña: el PIN identifica al usuario.
  Las contraseñas de demostración se guardan sin cifrar en el navegador.
- **Caída de la red simulada con un botón**, además de reaccionar a la red real del navegador.
- **Datos inventados.** Los nombres de personas, agricultores, transportistas y matrículas no son reales.

## Diferencias con la documentación

Cuando el prototipo validado con el cliente y la ERS o el DAS no coinciden, se ha seguido el prototipo:

- **CU-001.** El operario no teclea el lote: abre el proceso desde la lista (`validarLoteActivo` acepta
  el lote de tolva o el código del proceso). No hay pantalla de resumen ni botón «Corregir»: el valor se
  resalta en rojo mientras se escribe y se corrige después con «Editar». Cada corrección se añade al
  histórico en lugar de sobrescribir la lectura anterior.
- **CU-001, excepción 6.1.** La ERS avisa al gerente y al jefe de molino; se sigue REGN-011 y el DAS:
  avisa a todos los usuarios activos y siempre al gerente.
- **CU-002.** No hay pantalla de resumen: REGN-010 se comprueba al guardar, con un aviso que ofrece
  actualizar la incidencia abierta, cerrarla y registrar la nueva, o cancelar. La descripción es
  obligatoria, como en el formulario del prototipo. Si una desviación automática sigue abierta en el
  mismo proceso, la nueva lectura se añade a esa incidencia y se vuelve a avisar.
- **CU-003.** El gerente elige el depósito de una lista en lugar de teclear el código; el servicio
  acepta también lotes de aceite y de tolva. El informe se descarga como HTML imprimible y el QR es un
  código de texto (OPSIS-023 devuelve una cadena).
- **CU-005.** El DAS descuenta el aceite al firmar el albarán (OPSIS-015); el prototipo lo descuenta
  cuando sale la cisterna. Se sigue el prototipo: `firmarYGenerarAlbaran` firma y genera el albarán, y
  `confirmarSalidaExpedicion` vuelve a comprobar el aceite disponible y lo descuenta.
- **CU-006.** `ejecutarPlanificacionLote` calcula los kilos que caben en la tolva, en lugar de
  recibirlos como parámetro (OPSIS-006).
- **CU-007.** El prototipo reparte una tolva entre varias líneas, así que `prepararResumenVaciado` y
  `ejecutarVaciadoYCrearProceso` reciben los repartos (línea y kilos) y las horas de inicio y fin, en
  lugar de una sola línea (OPSIS-009 y 010). El prototipo dejaba vaciar cualquier tolva; ahora se
  comprueba el orden de molienda (REGN-002) y saltárselo pide confirmación.
- **REGN-007 / REST-004.** Se interpreta como **un proceso por fase**, no un proceso por línea, por
  decisión del equipo: en una almazara real una línea puede tener un proceso moliendo y otro batiendo
  a la vez, como en los datos validados.
- **Datos de ejemplo.** La Tolva 2 empieza con dos incidencias abiertas (INC-104 e INC-105), como en el
  prototipo validado, que no comprobaba REGN-010. Las incidencias nuevas ya cumplen la regla.

## Ejecutar en local

Requiere Node.js 20.19 o superior. Los estilos son Tailwind CSS 3, que Vite compila al arrancar o al
construir la aplicación: no hace falta ningún paso aparte.

```bash
npm install
```

```bash
npm run dev
```

Abre <http://localhost:5173/IR2627-G3-BB-05-PrototipoFuncional/> (planta) y
<http://localhost:5173/IR2627-G3-BB-05-PrototipoFuncional/gerencia.html> (oficina).

Tests de los servicios (Vitest):

```bash
npm test
```

Versión de producción, con el service worker:

```bash
npm run build
```

```bash
npm run preview
```

La versión de producción se abre en <http://localhost:4173/IR2627-G3-BB-05-PrototipoFuncional/>.

El workflow `.github/workflows/pages.yml` pasa los tests, construye la aplicación y la publica en
GitHub Pages en cada push a `main`. `.github/workflows/ci.yml` pasa los tests y la construye en las
demás ramas y en las pull requests.

## Estructura del repositorio

```text
index.html             Página de planta (móvil y tablet), evolución del prototipo de interfaz validado
gerencia.html          Página de oficina del gerente
src/
  config.js            Nombre de la cooperativa, municipio y dominio de correo de los datos de ejemplo
  estilos/             Entrada de Tailwind CSS, que se compila con Vite (tailwind.config.js)
  interfaz/            Capa de presentación de las dos páginas
  servicios/           Lógica de negocio (operaciones OPSIS del DAS)
  integracion/         Pasarelas simuladas con el ERP y con Oleoestepa
  datos/               Persistencia, datos de demostración y cola sin conexión
public/iconos/         Iconos de la PWA
vite/pwa.js            Genera los manifest y el service worker al construir
tests/                 Tests de Vitest de los servicios
docs/                  ERS, DAS y capturas
```

Los prototipos de interfaz originales (`prototipo-ui/movil.html` y `prototipo-ui/escritorio.html`) se
convirtieron en `index.html` y `gerencia.html`. Siguen en el historial de git, en el commit `3fc831a`.

## Contexto académico

Proyecto de la asignatura **Ingeniería de Requisitos** de la Universidad de Sevilla, curso 2026-2027.
Los requisitos se elicitaron con la cooperativa La Purísima de Herrera siguiendo la metodología
**MADEJA**. Este prototipo funcional es material opcional de la tercera entrega y parte de dos
documentos, que están en `docs/`:

- `docs/ERS.pdf`: Especificación de Requisitos del Sistema, con los casos de uso, los requisitos y las
  reglas de negocio.
- `docs/DAS.pdf`: Documento de Análisis del Sistema, con la arquitectura, el modelo de clases, los
  diagramas de secuencia y la interfaz de servicios.

### Autores

Equipo **IR-G3-BB-05**:

- Hiba Aglou
- Julián Canela Ramos
- Rafael David Caro Medina
- Daniel Lorenzo Casas
- Noelia Páez Páez
- Juan Quintana Fernández
