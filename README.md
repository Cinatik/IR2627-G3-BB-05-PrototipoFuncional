# Prototipo funcional · Gestión de planta de una almazara

Prototipo funcional del sistema de gestión de planta de una almazara cooperativa
(registro de producción, incidencias, trazabilidad, bodega y expediciones).
Proyecto de la asignatura **Ingeniería de Requisitos** (Universidad de Sevilla,
curso 2026-2027), equipo **IR-G3-BB-05**.

## Demo

- Móvil y tablet (operarios, jefes y gerente en planta):
  <https://cinatik.github.io/IR2627-G3-BB-05-PrototipoFuncional/>
- Panel de oficina del gerente:
  <https://cinatik.github.io/IR2627-G3-BB-05-PrototipoFuncional/gerencia.html>

> README en construcción: los PIN de prueba, las capturas, las simplificaciones
> del prototipo y la tabla de trazabilidad se añadirán en las próximas entregas.

## Ejecutar en local

Requiere Node.js 20.19 o superior.

```bash
npm install
npm run dev
```

`npm run build` genera la versión publicable en `dist/`. El workflow
`.github/workflows/pages.yml` la publica en GitHub Pages en cada push a `main`.

## Estructura

- `index.html`: interfaz para tablet y móvil. Evoluciona el prototipo de interfaz
  validado con el cliente (antes `prototipo-ui/movil.html`; el original sigue en el
  historial de git, commit `3fc831a`).
- `gerencia.html`: panel de oficina del gerente (antes `prototipo-ui/escritorio.html`).
- `src/config.js`: nombre de la cooperativa, localidad y dominio de correo de los
  datos de demostración. Todos los datos de demostración son inventados.
- `docs/`: Especificación de Requisitos del Sistema (ERS) y Documento de Análisis
  del Sistema (DAS).
