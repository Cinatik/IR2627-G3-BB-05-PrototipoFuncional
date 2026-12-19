/**
 * Componentes de interfaz compartidos por las dos páginas (capa de
 * presentación): diálogo de opciones, informe de trazabilidad en pantalla y
 * como archivo, y resaltado de campos obligatorios.
 */
import { COOPERATIVA } from '../config.js';
import { ErrorIntegracion, ErrorNegocio } from '../errores.js';

/** Escapa un texto para insertarlo en HTML. */
export function escaparHTML(texto) {
  return String(texto ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Pasa '2026-11-13 08:40' a '13/11/2026 08:40'. */
export function formatoFecha(fecha) {
  if (!fecha) return '';
  const [dia, hora] = fecha.split(' ');
  const [anyo, mes, d] = dia.split('-');
  return `${d}/${mes}/${anyo}${hora ? ` ${hora}` : ''}`;
}

/** Texto para el usuario de un error lanzado por un servicio. */
export function mensajeDeError(error) {
  if (error instanceof ErrorNegocio || error instanceof ErrorIntegracion) return error.message;
  console.error(error);
  return 'No se ha podido completar la operación. Inténtelo de nuevo';
}

// ---------------------------------------------------------------------------
// Diálogo con varias opciones
// ---------------------------------------------------------------------------

/**
 * Muestra un diálogo modal y devuelve una promesa con la opción elegida
 * ({ valor, casilla }) o null si se cancela.
 *
 * @param {object} opciones
 * @param {HTMLElement} [opciones.contenedor] elemento donde se monta (por defecto body)
 * @param {string} opciones.titulo
 * @param {string[]} opciones.parrafos textos del cuerpo
 * @param {{ valor: string, texto: string, principal?: boolean }[]} opciones.botones
 * @param {{ texto: string, marcada?: boolean }} [opciones.casilla] casilla opcional
 */
export function mostrarDialogo({ contenedor = document.body, titulo, parrafos = [], botones, casilla = null }) {
  return new Promise((resolver) => {
    const fijo = contenedor === document.body;
    const capa = document.createElement('div');
    capa.className = `${fijo ? 'fixed' : 'absolute'} inset-0 z-[60] bg-black/50 flex items-center justify-center p-5`;
    capa.setAttribute('role', 'dialog');
    capa.setAttribute('aria-modal', 'true');
    capa.setAttribute('aria-labelledby', 'dialogoTitulo');
    capa.innerHTML = `
      <div class="w-full max-w-sm bg-white rounded-[14px] p-5 space-y-3 shadow-2xl">
        <h2 id="dialogoTitulo" class="text-[16px] font-bold text-black leading-snug">${escaparHTML(titulo)}</h2>
        <div class="space-y-1.5">
          ${parrafos.map((p) => `<p class="text-[13px] text-[#1F1E22] leading-snug">${escaparHTML(p)}</p>`).join('')}
        </div>
        ${casilla ? `
        <label class="flex items-center justify-between gap-3 bg-[#E7E3EA] px-3.5 py-2.5 rounded cursor-pointer min-h-[48px]">
          <span class="text-[13px] font-semibold text-[#1F1E22]">${escaparHTML(casilla.texto)}</span>
          <input type="checkbox" data-casilla ${casilla.marcada ? 'checked' : ''} class="w-5 h-5 accent-neutral-900">
        </label>` : ''}
        <div class="flex flex-col gap-2 pt-1">
          ${botones.map((b) => `
          <button type="button" data-valor="${escaparHTML(b.valor)}"
            class="w-full min-h-[48px] px-4 rounded-[6px] text-[13px] font-semibold transition cursor-pointer ${b.principal
              ? 'bg-[#2C2C2A] hover:bg-neutral-800 text-white'
              : 'bg-white border border-[#D8D8D8] hover:bg-neutral-50 text-[#1F1E22]'}">${escaparHTML(b.texto)}</button>`).join('')}
          <button type="button" data-valor="" class="w-full min-h-[48px] text-[13px] font-semibold underline underline-offset-2 text-neutral-700 cursor-pointer">Cancelar</button>
        </div>
      </div>`;

    function cerrar(valor) {
      document.removeEventListener('keydown', alPulsarTecla);
      capa.remove();
      const marcada = capa.querySelector('[data-casilla]')?.checked ?? false;
      resolver(valor ? { valor, casilla: marcada } : null);
    }
    function alPulsarTecla(evento) {
      if (evento.key === 'Escape') cerrar(null);
    }
    capa.addEventListener('click', (evento) => {
      const boton = evento.target.closest('button[data-valor]');
      if (boton) cerrar(boton.dataset.valor);
      else if (evento.target === capa) cerrar(null);
    });
    document.addEventListener('keydown', alPulsarTecla);
    contenedor.appendChild(capa);
    capa.querySelector('button[data-valor]')?.focus();
  });
}

// ---------------------------------------------------------------------------
// Campos obligatorios (excepción 3 de CU-002: borde rojo en los que faltan)
// ---------------------------------------------------------------------------

const CLASES_CAMPO_INVALIDO = ['ring-2', 'ring-red-600'];

function cajaDelCampo(campo) {
  return campo.closest('.m3-filled-box') ?? campo;
}

/** Marca en rojo los campos que el navegador no deja enviar y los desmarca al corregirlos. */
export function activarResaltadoCamposObligatorios(raiz = document) {
  raiz.addEventListener('invalid', (evento) => {
    cajaDelCampo(evento.target).classList.add(...CLASES_CAMPO_INVALIDO);
  }, true);
  const desmarcar = (evento) => {
    if (evento.target.checkValidity?.()) cajaDelCampo(evento.target).classList.remove(...CLASES_CAMPO_INVALIDO);
  };
  raiz.addEventListener('input', desmarcar, true);
  raiz.addEventListener('change', desmarcar, true);
}

/** Marca en rojo unos campos concretos (por su id). */
export function marcarCamposInvalidos(ids) {
  ids.map((id) => document.getElementById(id)).filter(Boolean)
    .forEach((campo) => cajaDelCampo(campo).classList.add(...CLASES_CAMPO_INVALIDO));
}

// ---------------------------------------------------------------------------
// Informe de trazabilidad
// ---------------------------------------------------------------------------

const textoLinea = (linea) => (typeof linea === 'string' ? linea : linea.texto);

function claseLinea(linea) {
  const base = 'text-[11.5px] leading-snug';
  if (typeof linea === 'string') return `${base} text-[#49454F]`;
  return `${base} ${linea.alerta ? 'font-semibold text-red-700' : 'text-[#49454F]'}${linea.sub ? ' pl-3' : ''}`;
}

/**
 * HTML del informe para la pantalla, con las clases de cada página.
 *
 * @param {object} informe el que devuelve construirInforme o generarInforme
 * @param {{ claseCabecera: string, claseSeccion: string, fechaGeneracion: string }} estilo
 *   fechaGeneracion con el formato de los datos ('2026-11-13 08:40')
 */
export function renderizarInforme(informe, { claseCabecera, claseSeccion, fechaGeneracion }) {
  const item = (it) => `
    <div class="m3-filled-box px-3 py-2 space-y-0.5">
      <p class="text-[12.5px] font-bold text-[#1F1E22]">${escaparHTML(it.titulo)}</p>
      ${it.lineas.map((l) => `<p class="${claseLinea(l)}">${escaparHTML(textoLinea(l))}</p>`).join('')}
    </div>`;
  const seccion = (s) => `
    <div class="${claseSeccion}">
      <h2 class="text-[14px] font-bold text-black">${escaparHTML(s.titulo)}</h2>
      ${s.texto ? `<p class="text-[12px] text-[#49454F]">${escaparHTML(s.texto)}</p>` : ''}
      ${s.lista ? `<ul class="text-[12px] text-[#1F1E22] space-y-0.5">${s.lista.map((l) => `<li>• ${escaparHTML(l)}</li>`).join('')}</ul>` : ''}
      ${s.items.length ? s.items.map(item).join('') : (s.vacio ? `<p class="text-[12px] text-[#49454F]">${escaparHTML(s.vacio)}</p>` : '')}
    </div>`;

  return `
    <div class="${claseCabecera}">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-[15px] font-bold text-black">${escaparHTML(informe.titulo)}</h2>
        ${informe.qrDeposito ? `<span class="font-mono text-[10px] font-bold px-2 py-0.5 bg-[#E7E3EA] rounded">${escaparHTML(informe.qrDeposito)}</span>` : ''}
      </div>
      ${informe.cabecera.map((l) => `<p class="text-[12px] text-[#1F1E22]">${escaparHTML(l)}</p>`).join('')}
      <p class="text-[11px] text-[#49454F]">Informe generado el ${escaparHTML(formatoFecha(fechaGeneracion))}</p>
      ${informe.avisos.map((a) => `<p class="mt-1.5 rounded bg-amber-100 border border-amber-400 px-3 py-2 text-[12px] font-semibold text-amber-900">${escaparHTML(a)}</p>`).join('')}
    </div>
    ${informe.secciones.map(seccion).join('')}`;
}

/** Documento HTML independiente e imprimible con el informe generado. */
export function documentoInforme({ informe, qr, fechaGeneracion, usuario }) {
  const linea = (l) => `<p class="${typeof l === 'object' && l.alerta ? 'alerta' : ''}${typeof l === 'object' && l.sub ? ' sub' : ''}">${escaparHTML(textoLinea(l))}</p>`;
  const secciones = informe.secciones.map((s) => `
    <section>
      <h2>${escaparHTML(s.titulo)}</h2>
      ${s.texto ? `<p>${escaparHTML(s.texto)}</p>` : ''}
      ${s.lista ? `<ul>${s.lista.map((l) => `<li>${escaparHTML(l)}</li>`).join('')}</ul>` : ''}
      ${s.items.length
        ? s.items.map((it) => `<div class="item"><h3>${escaparHTML(it.titulo)}</h3>${it.lineas.map(linea).join('')}</div>`).join('')
        : `<p class="vacio">${escaparHTML(s.vacio)}</p>`}
    </section>`).join('');

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<title>Informe de trazabilidad · ${escaparHTML(informe.codigo)}</title>
<style>
  body { font-family: Inter, Roboto, Arial, sans-serif; color: #1f1e22; max-width: 820px; margin: 32px auto; padding: 0 20px; }
  header { border-bottom: 2px solid #2c2c2a; padding-bottom: 12px; margin-bottom: 8px; }
  .entidad { font-size: 12px; text-transform: uppercase; letter-spacing: .05em; color: #49454f; margin: 0; }
  h1 { font-size: 22px; margin: 4px 0; }
  h2 { font-size: 16px; margin: 22px 0 8px; border-bottom: 1px solid #ddd; padding-bottom: 4px; }
  h3 { font-size: 13px; margin: 0 0 4px; }
  p { font-size: 12.5px; margin: 2px 0; line-height: 1.4; }
  .item { background: #f3f1f5; border-radius: 6px; padding: 8px 12px; margin: 8px 0; break-inside: avoid; }
  .sub { padding-left: 14px; }
  .alerta { color: #b91c1c; font-weight: 600; }
  .aviso { background: #fef3c7; border: 1px solid #f59e0b; border-radius: 6px; padding: 8px 12px; font-weight: 600; }
  .vacio { color: #49454f; }
  .qr { font-family: monospace; font-size: 13px; border: 1px dashed #2c2c2a; display: inline-block; padding: 4px 8px; margin-top: 6px; }
  footer { margin-top: 28px; font-size: 11px; color: #6b7280; }
</style>
</head>
<body>
<header>
  <p class="entidad">${escaparHTML(COOPERATIVA.razonSocial)} · Informe de trazabilidad</p>
  <h1>${escaparHTML(informe.titulo)}</h1>
  ${informe.cabecera.map((l) => `<p>${escaparHTML(l)}</p>`).join('')}
  <p>Generado el ${escaparHTML(formatoFecha(fechaGeneracion))} por ${escaparHTML(usuario)}</p>
  ${qr ? `<p class="qr">Código QR del informe: ${escaparHTML(qr)}</p>` : ''}
  ${informe.avisos.map((a) => `<p class="aviso">${escaparHTML(a)}</p>`).join('')}
</header>
${secciones}
<footer>Prototipo funcional académico (Ingeniería de Requisitos, IR-G3-BB-05). Datos de demostración inventados.</footer>
</body>
</html>`;
}

/** Descarga el informe generado como archivo HTML. */
export function descargarInforme(resultado) {
  const blob = new Blob([documentoInforme(resultado)], { type: 'text/html;charset=utf-8' });
  const enlace = document.createElement('a');
  enlace.href = URL.createObjectURL(blob);
  enlace.download = `informe-trazabilidad-${resultado.informe.codigo}-${resultado.fechaGeneracion.slice(0, 10)}.html`;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
}
