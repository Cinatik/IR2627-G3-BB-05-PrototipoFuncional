/**
 * Interfaz de gerencia (gerencia.html): panel de oficina del gerente.
 *
 * Código de interfaz del prototipo validado, movido a un módulo ES. Los datos
 * de dominio son los del almacén compartido con index.html y se guardan en
 * localStorage; appState solo guarda aquí el estado de la pantalla.
 */
import { COOPERATIVA } from '../config.js';
import { ErrorNegocio } from '../errores.js';
import * as trazabilidad from '../servicios/consultaTrazabilidad.js';
import * as incidencias from '../servicios/gestionIncidencias.js';
import * as sinConexion from '../servicios/modoSinConexion.js';
import * as usuarios from '../servicios/usuarios.js';
import {
    exponerManejadores,
    iniciarSincronizacion,
    registrarServiceWorker,
    restablecerDatosDemostracion,
    vincularDatosCompartidos,
} from './comun.js';
import {
    activarResaltadoCamposObligatorios,
    descargarInforme,
    marcarCamposInvalidos,
    mensajeDeError,
    mostrarDialogo,
    renderizarInforme,
} from './componentes.js';

// RQNF-001: el equipo de oficina también puede trabajar sin conexión. Se inicia
// antes de leer ningún dato: si se quedó sin conexión, se recupera su vista local.
sinConexion.iniciarModoSinConexion({ dispositivo: 'oficina' });

// RQNF-011: aplicación web progresiva, instalable y disponible sin red
registrarServiceWorker();

const viewHeaders = {
    'resumen': { title: 'Panel General de Gerencia', sub: `Campaña 2026/2027 · ${COOPERATIVA.municipio} (${COOPERATIVA.provincia})` },
    'depositos': { title: 'Depósitos', sub: 'Bodega Vieja y Bodega Nueva · ficha, QR e informe de trazabilidad de cada depósito' },
    'trazabilidad': { title: 'Informe de Trazabilidad', sub: 'Agricultores, recepciones, molturación, incidencias y trasvases del aceite de un depósito' },
    'trasvases': { title: 'Trasvases entre Depósitos', sub: 'Movimientos internos de aceite entre depósitos y registro de mezclas' },
    'expediciones': { title: 'Expediciones', sub: 'Registro de la expedición, firma del transportista y albarán digital' },
    'usuarios': { title: 'Gestión de Usuarios', sub: 'Cuentas, roles y PIN de acceso a la tablet de planta' },
    'alertas': { title: 'Alertas e Incidencias', sub: 'Avisos del sistema e incidencias registradas en planta' },
    'perfil': { title: 'Mi Perfil', sub: 'Datos de la cuenta y notificaciones' }
};

// Mismos datos que la tablet: es un único sistema con dos accesos (tablet con PIN y oficina con usuario y contraseña).
// Aquí solo está el estado de la pantalla; los datos compartidos se añaden con vincularDatosCompartidos.
const appState = vincularDatosCompartidos({
    notificationsEnabled: true,
    selectedDepositIndex: 0,
    trazabilidadDeposito: 0,
    currentExpedition: null,
    profile: null,
    selectedProcesoCodigo: null,
    faseEditando: null
});

function ahora() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function nombreLinea(codigo) {
    const linea = appState.lineas.find(l => l.codigo === codigo);
    return linea ? linea.nombre : codigo;
}

// Pasa '2026-11-13 08:40' a '13/11/2026 08:40'
function formatoFecha(fecha) {
    if (!fecha) return '';
    const [dia, hora] = fecha.split(' ');
    const [anyo, mes, d] = dia.split('-');
    return `${d}/${mes}/${anyo} ${hora}`;
}

window.addEventListener('DOMContentLoaded', () => {
    // Los procesos y alertas de ejemplo ya vienen en los datos de demostración (src/datos/semilla.js)
    renderTodo();
    openDepositDetail(0);
    initSignatureCanvas();
    activarResaltadoCamposObligatorios(document);
    pintarEstadoConexion();
    if (!navigator.onLine) desconectar('red');
    navigateDesktop('resumen');
    openLoginModal();
});

function renderTodo() {
    renderDepositos();
    renderSelectsDepositos();
    updateTrasvasePreview();
    renderExpediciones();
    renderStaffUsers();
    renderAlertas();
    renderIncidencias();
    renderKpis();
}

function navigateDesktop(viewId) {
    document.querySelectorAll('#desktopViewport > section').forEach(sec => sec.classList.add('hidden'));
    const target = document.getElementById(`view-${viewId}`);
    if (target) target.classList.remove('hidden');

    // El informe de trazabilidad se abre desde Depósitos
    const navActivo = viewId === 'trazabilidad' ? 'depositos' : viewId;
    document.querySelectorAll('.nav-item').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.nav === navActivo);
    });

    if (viewHeaders[viewId]) {
        document.getElementById('headerViewTitle').textContent = viewHeaders[viewId].title;
        document.getElementById('headerViewSubtitle').textContent = viewHeaders[viewId].sub;
    }
    document.getElementById('desktopViewport').scrollTop = 0;
}

/* Simulación de conexión Online / Offline */
// Botón de conexión: simula la caída de la red de la oficina (RQNF-001). Al
// reconectar, las operaciones pendientes se aplican y el contador vuelve a cero.
function toggleOfflineMode() {
    if (!sinConexion.estaSinConexion()) {
        desconectar('manual');
    } else {
        reconectar();
    }
}

let desconexionPorRed = false;

function desconectar(motivo) {
    if (sinConexion.estaSinConexion()) return;
    sinConexion.desconectar();
    desconexionPorRed = motivo === 'red';
    pintarEstadoConexion();
    showToast('Sin conexión: los cambios se guardan en local');
}

function reconectar() {
    const { aplicadas, fallidas } = sinConexion.reconectar();
    desconexionPorRed = false;
    pintarEstadoConexion();
    refrescarPantalla();
    showToast(aplicadas.length ? `Conexión recuperada: ${aplicadas.length} registro(s) sincronizados` : 'Conexión restablecida');
    if (fallidas.length) {
        mostrarDialogo({
            titulo: `${fallidas.length} registro(s) no se han podido sincronizar`,
            parrafos: [
                ...fallidas.map(f => `${f.op.descripcion || f.op.operacion}: ${f.mensaje}`),
                'Los datos han cambiado mientras el equipo estaba sin conexión. Revíselos y vuelva a registrarlos si hace falta.'
            ],
            botones: [{ valor: 'ok', texto: 'Entendido', principal: true }]
        });
    }
}

// Botón y contador de pendientes según el estado de la conexión
function pintarEstadoConexion() {
    const sin = sinConexion.estaSinConexion();
    document.getElementById('offlineToggleBtn').className = sin
        ? 'flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-100 border border-amber-400 text-amber-900 text-xs font-semibold cursor-pointer transition'
        : 'flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-semibold cursor-pointer transition';
    document.getElementById('offlineDot').className = sin ? 'w-2.5 h-2.5 rounded-full bg-amber-500' : 'w-2.5 h-2.5 rounded-full bg-emerald-500';
    document.getElementById('offlineLabel').textContent = sin ? 'Offline (guardado local)' : 'Online';
    updateSyncBadge();
}

// Vuelve a pintar las vistas (tras sincronizar o deshacer cambios)
function refrescarPantalla() {
    renderTodo();
    renderTrazabilidad();
}

// Ejecuta una operación de servicio: con conexión se aplica; sin conexión queda pendiente en el equipo
function operar(nombre, argumentos, descripcion) {
    const { aplicada, resultado } = sinConexion.ejecutar(nombre, argumentos, descripcion);
    if (!aplicada) updateSyncBadge();
    return { aplicada, resultado };
}

// Aviso al usuario tras una operación; sin conexión, indica que queda pendiente de sincronizar
function recordOperation(description, aplicada = true) {
    showToast(aplicada ? description : `${description} (pendiente de sincronizar)`);
}

function updateSyncBadge() {
    const badge = document.getElementById('syncQueueBadge');
    const pendientes = sinConexion.pendientes().length;
    badge.textContent = `${pendientes} pendientes`;
    badge.classList.toggle('hidden', pendientes === 0);
}

function showToast(msg) {
    const toast = document.getElementById('appToast');
    toast.textContent = msg;
    toast.classList.remove('opacity-0', 'translate-y-2');
    clearTimeout(window._toastTimer);
    window._toastTimer = setTimeout(() => {
        toast.classList.add('opacity-0', 'translate-y-2');
    }, 2600);
}

function iniciales(nombre) {
    return nombre.split(' ').filter(Boolean).slice(0, 2).map(p => p[0].toUpperCase()).join('');
}

        /* Panel general: lo pendiente, la campaña, la bodega y los últimos movimientos */
function renderKpis() {
    renderPendientes();
    renderCampana();
    renderMovimientos();
    const litros = appState.depositos.reduce((s, d) => s + d.ocupacion, 0);
    const capacidad = appState.depositos.reduce((s, d) => s + d.capacidad, 0);
    document.getElementById('panelBodegaTotal').textContent = `${litros.toLocaleString('es-ES')} / ${capacidad.toLocaleString('es-ES')} L`;
}

function renderPendientes() {
    const items = [];
    const linea = (color, texto, detalle, accion) => items.push({ color, texto, detalle, accion });

    misAlertas().filter(a => a.gravedad === 'critica').forEach(a =>
        linea('red', `Alerta crítica: ${a.title}`, a.detail || formatoFecha(a.fechaHora), "verPestanaAlertas('alertas')"));
    appState.incidencias.filter(i => !i.fechaHoraResolucion).forEach(i =>
        linea('red', `${i.id} · ${i.tipo} (${i.zona}) sin resolver`, `Abierta desde el ${formatoFecha(i.fechaHoraIncidencia)} · ${i.origen}`, "verPestanaAlertas('incidencias')"));
    appState.expediciones.filter(e => e.estado !== 'Enviada').forEach(e =>
        linea('amber', `${e.code} ${e.estado.toLowerCase()}, pendiente de envío`, `${cantidadTotal(e).toLocaleString('es-ES')} L desde ${textoExtracciones(e)} · ${e.transportista}`, "navigateDesktop('expediciones')"));
    appState.depositos.forEach((d, idx) => {
        const pct = Math.round((d.ocupacion / d.capacidad) * 100);
        if (pct >= 90) linea('amber', `${d.codigo} al ${pct} %`, `Quedan ${(d.capacidad - d.ocupacion).toLocaleString('es-ES')} L libres`, `verDeposito(${idx})`);
    });
    const sinLab = appState.recepciones.filter(r => !r.analisis || r.analisis.rendimiento == null || r.analisis.acidez == null);
    if (sinLab.length) {
        linea('blue', `${sinLab.length} recepción(es) sin resultado de laboratorio`, `${sinLab.map(r => r.numVale).join(', ')} · se completan en la tablet, en «Listado de recepciones»`, null);
    }

    const colores = {
        red: 'border-red-500 bg-red-50',
        amber: 'border-amber-500 bg-amber-50',
        blue: 'border-blue-500 bg-blue-50'
    };
    document.getElementById('panelPendientes').innerHTML = items.length
        ? items.map(it => `
            <${it.accion ? `button onclick="${it.accion}"` : 'div'} class="w-full text-left border-l-4 ${colores[it.color]} rounded-r-lg px-4 py-2.5 flex items-center justify-between gap-3 ${it.accion ? 'hover:brightness-95 cursor-pointer' : ''}">
                <span>
                    <strong class="block text-sm text-neutral-900">${it.texto}</strong>
                    <span class="block text-xs text-neutral-600">${it.detalle}</span>
                </span>
                ${it.accion ? '<span class="text-neutral-500 font-bold">›</span>' : ''}
            </${it.accion ? 'button' : 'div'}>
        `).join('')
        : '<p class="text-sm font-semibold text-emerald-700">Todo al día: no hay nada pendiente.</p>';
}

function renderCampana() {
    const kgAceituna = appState.recepciones.reduce((s, r) => s + r.kgAceituna, 0);
    const agricultores = new Set(appState.recepciones.map(r => r.agricultor)).size;
    const terminados = appState.procesos.filter(p => p.fechaFin);
    const litrosProducidos = appState.procesos.reduce((s, p) => s + p.lotesAceite.reduce((t, l) => t + l.litros, 0), 0);
    const enviadas = appState.expediciones.filter(e => e.estado === 'Enviada');
    const litrosExpedidos = enviadas.reduce((s, e) => s + cantidadTotal(e), 0);

    // Rendimiento y acidez medios, ponderados por los kg de cada recepción
    const conRend = appState.recepciones.filter(r => r.analisis && r.analisis.rendimiento != null);
    const kgRend = conRend.reduce((s, r) => s + r.kgAceituna, 0);
    const rendimiento = kgRend ? conRend.reduce((s, r) => s + r.analisis.rendimiento * r.kgAceituna, 0) / kgRend : null;
    const conAcidez = appState.recepciones.filter(r => r.analisis && r.analisis.acidez != null);
    const kgAcidez = conAcidez.reduce((s, r) => s + r.kgAceituna, 0);
    const acidez = kgAcidez ? conAcidez.reduce((s, r) => s + r.analisis.acidez * r.kgAceituna, 0) / kgAcidez : null;

    const tarjeta = (titulo, valor, detalle) => `
        <div class="bg-white border border-neutral-200 rounded-2xl p-5">
            <span class="text-xs font-semibold uppercase text-neutral-500">${titulo}</span>
            <strong class="block text-2xl font-extrabold text-neutral-900 mt-2">${valor}</strong>
            <p class="text-xs text-neutral-500 mt-1">${detalle}</p>
        </div>`;

    document.getElementById('panelCampana').innerHTML = [
        tarjeta('Aceituna recibida', `${kgAceituna.toLocaleString('es-ES')} kg`, `${appState.recepciones.length} recepciones de ${agricultores} agricultores`),
        tarjeta('Aceite producido', `${litrosProducidos.toLocaleString('es-ES')} L`, `${terminados.length} procesos de molturación terminados`),
        tarjeta('Aceite expedido', `${litrosExpedidos.toLocaleString('es-ES')} L`, `${enviadas.length} expedición(es) enviada(s)`),
        tarjeta('Rendimiento medio', rendimiento != null ? `${rendimiento.toFixed(1).replace('.', ',')} %` : '—', acidez != null ? `Acidez media ${acidez.toFixed(2).replace('.', ',')}º` : 'Sin análisis')
    ].join('');
}

function barrasBodega() {
    return ZONAS.map(zona => `
        <div class="space-y-2">
            <h4 class="text-xs font-bold uppercase tracking-wide text-[#49454F]">${zona}</h4>
            ${appState.depositos.map((d, idx) => {
                if (d.zona !== zona) return '';
                const pct = Math.round((d.ocupacion / d.capacidad) * 100);
                const color = pct >= 90 ? 'bg-red-600' : pct >= 70 ? 'bg-amber-500' : 'bg-emerald-600';
                return `
                    <button onclick="verDeposito(${idx})" class="w-full text-left space-y-1 hover:bg-neutral-50 rounded px-1 py-1 cursor-pointer">
                        <div class="flex justify-between text-xs">
                            <strong class="text-neutral-900">${d.codigo} <span class="font-normal text-neutral-500">· ${d.tipo}</span></strong>
                            <span class="text-neutral-700">${d.ocupacion.toLocaleString('es-ES')} L · ${pct} %</span>
                        </div>
                        <div class="w-full h-1.5 bg-neutral-200 rounded-full overflow-hidden">
                            <div class="h-full ${color} rounded-full" style="width:${pct}%"></div>
                        </div>
                    </button>`;
            }).join('')}
        </div>
    `).join('');
}

function renderMovimientos() {
    const mov = [];
    appState.expediciones.forEach(e => {
        if (e.fechaEnvio) mov.push({ fecha: e.fechaEnvio, tipo: 'Expedición', texto: `${e.code} enviada · ${cantidadTotal(e).toLocaleString('es-ES')} L desde ${textoExtracciones(e)}` });
        if (e.documento) mov.push({ fecha: e.documento.fechaGeneracion, tipo: 'Expedición', texto: `${e.code} firmada por ${e.transportista}` });
    });
    appState.depositos.forEach(d => (d.trasvasesRecibidos || []).forEach(t =>
        mov.push({ fecha: t.fecha, tipo: 'Trasvase', texto: `${t.desde} → ${d.codigo} · ${t.litros.toLocaleString('es-ES')} L` })));
    appState.procesos.filter(p => p.fechaFin).forEach(p =>
        mov.push({ fecha: p.fechaFin, tipo: 'Molturación', texto: `${p.codigo} terminado · ${p.lotesAceite.map(l => `${l.litros.toLocaleString('es-ES')} L a ${l.deposito}`).join(', ')}` }));
    appState.incidencias.forEach(i => {
        mov.push({ fecha: i.fechaHoraIncidencia, tipo: 'Incidencia', texto: `${i.id} · ${i.tipo} (${i.zona})` });
        if (i.fechaHoraResolucion) mov.push({ fecha: i.fechaHoraResolucion, tipo: 'Incidencia', texto: `${i.id} resuelta` });
    });
    appState.recepciones.forEach(r =>
        mov.push({ fecha: r.fechaInicio, tipo: 'Recepción', texto: `${r.numVale} · ${r.kgAceituna.toLocaleString('es-ES')} kg de ${r.agricultor.split(' · ')[1] || r.agricultor}` }));

    const colorTipo = {
        'Expedición': 'bg-blue-100 text-blue-800',
        'Trasvase': 'bg-violet-100 text-violet-800',
        'Molturación': 'bg-emerald-100 text-emerald-800',
        'Incidencia': 'bg-red-100 text-red-800',
        'Recepción': 'bg-amber-100 text-amber-800'
    };
    document.getElementById('panelMovimientos').innerHTML = mov
        .sort((a, b) => b.fecha.localeCompare(a.fecha))
        .slice(0, 8)
        .map(m => `
            <div class="py-2.5 flex items-center gap-4 text-sm">
                <span class="w-32 shrink-0 text-xs text-neutral-500">${formatoFecha(m.fecha)}</span>
                <span class="w-24 shrink-0 text-center text-[10.5px] font-bold px-2 py-0.5 rounded ${colorTipo[m.tipo]}">${m.tipo}</span>
                <span class="text-neutral-800">${m.texto}</span>
            </div>
        `).join('');
}

/* Depósitos, agrupados por bodega */
const ZONAS = ['Bodega Vieja', 'Bodega Nueva'];

function tarjetaDeposito(dep, idx, accion, seleccionado) {
    const pct = Math.round((dep.ocupacion / dep.capacidad) * 100);
    return `
        <button onclick="${accion}(${idx})" class="m3-filled-box ${seleccionado ? 'ring-2 ring-neutral-900' : ''} p-4 text-left space-y-2 hover:bg-[#DFDAE4] cursor-pointer w-full">
            <div class="flex items-center justify-between">
                <strong class="text-sm text-[#1F1E22]">${dep.nombre} (${dep.codigo})</strong>
                <span class="text-xs font-semibold text-neutral-700">${pct}%</span>
            </div>
            <p class="text-xs text-[#49454F]">${dep.tipo} · Acidez ${dep.acidez} · ${dep.ecologico ? 'Ecológico' : 'API'}${dep.esMezcla ? ' · Mezcla' : ''}</p>
            <span class="inline-block text-[10.5px] font-bold px-2 py-0.5 rounded ${claseEstadoOcupacion(estadoDeposito(dep))}">${estadoDeposito(dep)}</span>
            <div class="w-full h-2 bg-white rounded-full overflow-hidden">
                <div class="h-full bg-emerald-600 rounded-full" style="width:${pct}%"></div>
            </div>
            <p class="text-xs font-semibold text-neutral-800">${dep.ocupacion.toLocaleString('es-ES')} / ${dep.capacidad.toLocaleString('es-ES')} L</p>
        </button>
    `;
}

// EstadoOcupacion derivado de la capacidad ocupada
function estadoDeposito(dep) {
    if (dep.ocupacion <= 0) return 'Vacío';
    if (dep.ocupacion >= dep.capacidad) return 'Lleno';
    return 'Parcialmente lleno';
}

function claseEstadoOcupacion(estado) {
    if (estado === 'Lleno') return 'bg-red-100 text-red-800';
    if (estado === 'Vacío') return 'bg-neutral-200 text-neutral-700';
    return 'bg-amber-100 text-amber-800';
}

function gruposDepositos(accion, marcarSeleccionado) {
    return ZONAS.map(zona => `
        <div class="space-y-2">
            <h4 class="text-xs font-bold uppercase tracking-wide text-[#49454F] border-b border-neutral-200 pb-1">${zona}</h4>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                ${appState.depositos.map((dep, idx) => dep.zona === zona
                    ? tarjetaDeposito(dep, idx, accion, marcarSeleccionado && idx === appState.selectedDepositIndex)
                    : '').join('')}
            </div>
        </div>
    `).join('');
}

function renderDepositos() {
    document.getElementById('depositosListContainer').innerHTML = gruposDepositos('openDepositDetail', true);
    document.getElementById('dashboardDepositosGrid').innerHTML = barrasBodega();
}

function verDeposito(idx) {
    openDepositDetail(idx);
    navigateDesktop('depositos');
}

function openDepositDetail(idx) {
    appState.selectedDepositIndex = idx;
    renderDepositos();
    const dep = appState.depositos[idx];
    const trasvases = dep.trasvasesRecibidos || [];
    document.getElementById('depDetailCard').innerHTML = `
        <div class="flex items-center justify-between border-b border-neutral-200 pb-3">
            <div>
                <span class="text-xs font-bold uppercase text-neutral-500">Ficha del depósito</span>
                <h4 class="text-lg font-bold text-black">${dep.nombre} (${dep.codigo})</h4>
            </div>
            <span class="font-mono text-xs font-bold px-2.5 py-1 bg-[#E7E3EA] rounded">${dep.codigoQR}</span>
        </div>
        <div class="space-y-3 text-sm">
            <div class="m3-filled-box px-3.5 py-2.5">
                <span class="block text-[11px] text-[#49454F]">Zona de almacén y tipo de aceite</span>
                <strong class="text-[#1F1E22]">${dep.zona} · ${dep.tipo} (Acidez ${dep.acidez})</strong>
            </div>
            <div class="m3-filled-box px-3.5 py-2.5">
                <span class="block text-[11px] text-[#49454F]">Ocupación / Capacidad</span>
                <strong class="text-[#1F1E22]">${dep.ocupacion.toLocaleString('es-ES')} / ${dep.capacidad.toLocaleString('es-ES')} litros · ${estadoDeposito(dep)}</strong>
            </div>
            <div class="m3-filled-box px-3.5 py-2.5">
                <span class="block text-[11px] text-[#49454F]">Tipo de producción y mezcla</span>
                <strong class="text-[#1F1E22]">${dep.ecologico ? 'Ecológico' : 'Producción integrada (API)'} · ${dep.esMezcla ? `Mezcla: ${dep.comentariosMezcla}` : 'Sin mezcla'}</strong>
            </div>
            <div class="m3-filled-box px-3.5 py-2.5">
                <span class="block text-[11px] text-[#49454F]">Lotes de aceite asociados</span>
                <ul class="mt-1.5 space-y-1 font-semibold text-[#1F1E22] text-xs">
                    ${dep.lotes.map(l => `<li>• ${l}</li>`).join('')}
                </ul>
            </div>
            ${trasvases.length ? `
            <div class="m3-filled-box px-3.5 py-2.5">
                <span class="block text-[11px] text-[#49454F]">Trasvases recibidos</span>
                <ul class="mt-1.5 space-y-1 text-[#1F1E22] text-xs">
                    ${trasvases.map(t => `<li>• Desde ${t.desde}: ${t.litros.toLocaleString('es-ES')} L (${formatoFecha(t.fecha)})${t.lote ? ` · Lote ${t.lote}` : ''}</li>`).join('')}
                </ul>
            </div>` : ''}
        </div>
    `;
}

function syncOleoestepaQR() {
    const dep = appState.depositos[appState.selectedDepositIndex];
    showToast(`Intranet Oleoestepa (${dep.codigoQR}): Certificado AOVE · Acidez ${dep.acidez}`);
}

function abrirTrazabilidad(idx) {
    appState.trazabilidadDeposito = idx;
    const select = document.getElementById('traceDepositoSelect');
    select.innerHTML = appState.depositos.map((d, i) =>
        `<option value="${i}" ${i === idx ? 'selected' : ''}>${d.codigo} · ${d.nombre} (${d.zona})</option>`).join('');
    renderTrazabilidad();
    navigateDesktop('trazabilidad');
}

// CU-003: el informe lo reúne el servicio de trazabilidad (OPSIS-022) a partir del código del depósito
function renderTrazabilidad() {
    const container = document.getElementById('trazabilidadContainer');
    if (!container) return;
    const dep = appState.depositos[appState.trazabilidadDeposito];
    if (!dep) {
        container.innerHTML = '<p class="text-[12px] text-[#49454F] text-center">Elija un depósito en «Depósitos» y pulse «Informe de trazabilidad».</p>';
        return;
    }
    try {
        const informe = trazabilidad.construirInforme(trazabilidad.obtenerTrazabilidad(dep.codigo));
        container.innerHTML = renderizarInforme(informe, {
            claseCabecera: 'bg-white border border-neutral-200 rounded-2xl p-5 space-y-1 xl:col-span-2',
            claseSeccion: 'bg-white border border-neutral-200 rounded-2xl p-5 space-y-2.5',
            fechaGeneracion: ahora()
        });
    } catch (error) {
        container.innerHTML = `<p class="text-[12px] font-semibold text-red-700">${mensajeDeError(error)}</p>`;
    }
}

// OPSIS-023: genera el informe (con código QR si se pide) y lo descarga como archivo
async function exportarTrazabilidad() {
    const dep = appState.depositos[appState.trazabilidadDeposito];
    if (!dep) {
        showToast('Elija primero un depósito');
        return;
    }
    const respuesta = await mostrarDialogo({
        titulo: `Exportar el informe de ${dep.codigo}`,
        parrafos: ['Se descargará el informe de trazabilidad como documento HTML, listo para imprimir o guardar en PDF.'],
        casilla: { texto: 'Incluir código QR', marcada: false },
        botones: [{ valor: 'exportar', texto: 'Descargar informe', principal: true }]
    });
    if (!respuesta) return;
    try {
        const { aplicada, resultado } = operar('consultaTrazabilidad.generarInforme',
            [dep.codigo, { incluirQR: respuesta.casilla, nombreUsuario: usuarioActual() }], `Informe de ${dep.codigo}`);
        descargarInforme(resultado);
        recordOperation(`Informe de trazabilidad de ${dep.codigo} exportado${resultado.qr ? ' con código QR' : ''}`, aplicada);
    } catch (error) {
        showToast(mensajeDeError(error));
    }
}

/* Trasvases entre depósitos */
function renderSelectsDepositos() {
    ['trasvOrigen', 'trasvDestino'].forEach((id, n) => {
        const select = document.getElementById(id);
        const actual = select.value !== '' ? select.value : String(n);
        select.innerHTML = appState.depositos.map((d, i) =>
            `<option value="${i}">${d.codigo} · ${d.nombre} (${d.zona}) · ${d.ocupacion.toLocaleString('es-ES')} L${d.ecologico ? ' · Eco' : ''}</option>`).join('');
        select.value = actual;
    });
}

function updateTrasvasePreview() {
    const origIdx = parseInt(document.getElementById('trasvOrigen').value, 10);
    const destIdx = parseInt(document.getElementById('trasvDestino').value, 10);
    const cant = parseInt(document.getElementById('trasvCantidad').value || '0', 10);
    const orig = appState.depositos[origIdx];
    const dest = appState.depositos[destIdx];
    const box = document.getElementById('trasvasePreviewBox');

    if (origIdx === destIdx) {
        box.innerHTML = '<p class="text-sm text-amber-800 font-semibold">El depósito de destino tiene que ser distinto del de origen.</p>';
        return;
    }
    const aviso = cant > orig.ocupacion
        ? `<p class="text-sm text-red-700 font-semibold">${orig.codigo} solo tiene ${orig.ocupacion.toLocaleString('es-ES')} L.</p>`
        : dest.ocupacion + cant > dest.capacidad
            ? `<p class="text-sm text-red-700 font-semibold">En ${dest.codigo} solo caben ${(dest.capacidad - dest.ocupacion).toLocaleString('es-ES')} L más.</p>`
            : dest.ocupacion > 0 && dest.ecologico !== orig.ecologico
                ? `<p class="text-sm text-red-700 font-semibold">${orig.codigo} es ${orig.ecologico ? 'ecológico' : 'API'} y ${dest.codigo} es ${dest.ecologico ? 'ecológico' : 'API'}: no se pueden mezclar.</p>`
                : '';

    box.innerHTML = `
        <div class="p-4 rounded-xl bg-[#F9F9F9] border border-neutral-200 space-y-1">
            <span class="text-xs font-bold uppercase text-neutral-500">Origen: ${orig.nombre} (${orig.codigo}) · ${orig.zona}</span>
            <p class="text-sm font-bold text-neutral-900">${orig.ocupacion.toLocaleString('es-ES')} L → <span class="text-amber-700">${Math.max(0, orig.ocupacion - cant).toLocaleString('es-ES')} L</span></p>
        </div>
        <div class="p-4 rounded-xl bg-[#F9F9F9] border border-neutral-200 space-y-1">
            <span class="text-xs font-bold uppercase text-neutral-500">Destino: ${dest.nombre} (${dest.codigo}) · ${dest.zona}</span>
            <p class="text-sm font-bold text-neutral-900">${dest.ocupacion.toLocaleString('es-ES')} L → <span class="text-emerald-700">${(dest.ocupacion + cant).toLocaleString('es-ES')} L</span> de ${dest.capacidad.toLocaleString('es-ES')} L</p>
        </div>
        ${aviso}
    `;
}

function submitTrasvase(e) {
    e.preventDefault();
    const origIdx = parseInt(document.getElementById('trasvOrigen').value, 10);
    const destIdx = parseInt(document.getElementById('trasvDestino').value, 10);
    const cant = parseInt(document.getElementById('trasvCantidad').value || '0', 10);
    const mezcla = document.getElementById('trasvMezcla').checked;
    const orig = appState.depositos[origIdx];
    const dest = appState.depositos[destIdx];

    if (origIdx === destIdx) {
        showToast('Seleccione un depósito destino diferente al origen');
        return;
    }
    if (cant > orig.ocupacion) {
        showToast(`${orig.codigo} solo tiene ${orig.ocupacion.toLocaleString('es-ES')} L`);
        return;
    }
    if (dest.ocupacion + cant > dest.capacidad) {
        showToast(`En ${dest.codigo} solo caben ${(dest.capacidad - dest.ocupacion).toLocaleString('es-ES')} L más`);
        return;
    }

    // RN: no se trasvasa ecológico a API ni al revés
    if (dest.ocupacion > 0 && dest.ecologico !== orig.ecologico) {
        showToast(`No se puede: ${orig.codigo} es ${orig.ecologico ? 'ecológico' : 'API'} y ${dest.codigo} es ${dest.ecologico ? 'ecológico' : 'API'}`);
        return;
    }

    // El trasvase genera un lote de aceite en el depósito de destino
    const comentario = document.getElementById('trasvComentario').value.trim();
    const lote = `LA-2026-${String(appState.contadorLoteAceite).padStart(3, '0')}`;
    appState.contadorLoteAceite++;
    const fecha = ahora();

    if (dest.ocupacion === 0) dest.ecologico = orig.ecologico;
    orig.ocupacion -= cant;
    dest.ocupacion += cant;
    dest.lotes.push(`Lote ${lote} (trasvase desde ${orig.codigo})`);
    if (mezcla) {
        dest.esMezcla = true;
        dest.comentariosMezcla = dest.comentariosMezcla ? `${dest.comentariosMezcla}; ${comentario}` : comentario;
    }
    if (orig.ocupacion === 0) {
        orig.lotes = [];
        orig.esMezcla = false;
        orig.comentariosMezcla = '';
    }
    appState.trasvases.unshift({ fechaHora: fecha, cantidad: cant, origen: orig.codigo, destino: dest.codigo, loteAceite: lote });
    dest.trasvasesRecibidos = dest.trasvasesRecibidos || [];
    dest.trasvasesRecibidos.push({ desde: orig.codigo, litros: cant, fecha, lote, comentario: mezcla ? comentario : '' });

    document.getElementById('trasvCantidad').value = '';
    document.getElementById('trasvComentario').value = '';
    renderTodo();
    openDepositDetail(destIdx);
    recordOperation(`Trasvase ${cant.toLocaleString('es-ES')} L (${orig.codigo} → ${dest.codigo}) · lote ${lote}`);
}

/* Expediciones (Expedicion, Extraccion, DocumentoExpedicion) */
// /cantidadTotal: atributo derivado, suma de las extracciones
function cantidadTotal(exp) {
    return exp.extracciones.reduce((suma, x) => suma + x.cantidad, 0);
}

function textoExtracciones(exp) {
    return exp.extracciones.map(x => `${x.deposito} (${x.cantidad.toLocaleString('es-ES')} L)`).join(' + ');
}


function siguienteCodigoExpedicion() {
    return `EXP-2026-0${appState.expediciones.length + 2}`;
}

function renderExpediciones() {
    const badgeEstado = estado => estado === 'Enviada' ? 'bg-emerald-100 text-emerald-800' :
                                  estado === 'Firmada' ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800';
    document.getElementById('expedicionesListContainer').innerHTML = appState.expediciones.map(exp => `
        <tr class="border-b border-neutral-100 align-top">
            <td class="py-2.5 pr-4 font-mono text-xs font-bold">${exp.code}</td>
            <td class="py-2.5 pr-4"><span class="text-[11px] font-bold px-2 py-0.5 rounded ${badgeEstado(exp.estado)}">${exp.estado}</span></td>
            <td class="py-2.5 pr-4 text-xs">${exp.extracciones.map(x => `${x.deposito}: ${x.cantidad.toLocaleString('es-ES')} L`).join('<br>')}</td>
            <td class="py-2.5 pr-4 font-semibold">${cantidadTotal(exp).toLocaleString('es-ES')} L</td>
            <td class="py-2.5 pr-4 text-xs">${exp.transportista}<br><span class="text-neutral-500">${exp.dni}</span></td>
            <td class="py-2.5 pr-4 text-xs">${exp.matricula}</td>
            <td class="py-2.5 pr-4 text-xs">${exp.documento ? `${exp.documento.numero}<br><span class="text-neutral-500">${formatoFecha(exp.documento.fechaGeneracion)}</span>` : '—'}</td>
            <td class="py-2.5 pr-4 text-xs">${exp.registradaPor}</td>
            <td class="py-2.5 pr-4 text-xs">${exp.fechaEnvio ? formatoFecha(exp.fechaEnvio) : '—'}</td>
            <td class="py-2.5 text-right">${exp.estado === 'Pendiente'
                ? `<button onclick="retomarExpedicion('${exp.code}')" class="m3-filled-btn px-3 text-[11px] whitespace-nowrap">Ir a firma</button>`
                : exp.estado === 'Firmada'
                    ? `<button onclick="confirmarSalida('${exp.code}')" class="m3-filled-btn px-3 text-[11px] whitespace-nowrap">Confirmar salida</button>`
                    : ''}</td>
        </tr>
    `).join('');
    document.getElementById('expNextCodeBadge').textContent = siguienteCodigoExpedicion();
}

function abrirNuevaExpedicion() {
    document.getElementById('formExpedicion').reset();
    document.getElementById('expExtraccionesContainer').innerHTML = '';
    anadirFilaExtraccion();
    mostrarPasoExpedicion('vacio');
    appState.currentExpedition = null;
    navigateDesktop('expediciones');
}

function mostrarPasoExpedicion(paso) {
    document.getElementById('expVacioBox').classList.toggle('hidden', paso !== 'vacio');
    document.getElementById('expFirmaBox').classList.toggle('hidden', paso !== 'firma');
    document.getElementById('expDocBox').classList.toggle('hidden', paso !== 'documento');
}

// Una fila por depósito del que se extrae aceite (clase Extraccion)
function anadirFilaExtraccion() {
    const opciones = appState.depositos.map((d, i) =>
        `<option value="${i}" ${d.ocupacion > 0 ? '' : 'disabled'}>${d.codigo} · ${d.nombre} (${d.zona}) · ${d.ocupacion.toLocaleString('es-ES')} L</option>`).join('');
    const fila = document.createElement('div');
    fila.className = 'fila-extraccion flex items-center gap-3';
    fila.innerHTML = `
        <div class="m3-filled-box px-3 pt-2 pb-1.5 flex-1">
            <span class="block text-[11px] text-[#49454F]">Depósito</span>
            <select class="exp-dep m3-filled-input bg-transparent" required>
                <option value="" disabled selected>Seleccione…</option>
                ${opciones}
            </select>
        </div>
        <div class="m3-filled-box px-3 pt-2 pb-1.5 w-40">
            <span class="block text-[11px] text-[#49454F]">Litros</span>
            <input type="number" min="1" required placeholder="Ej.: 2000" oninput="actualizarTotalExpedicion()" class="exp-cant m3-filled-input">
        </div>
        <button type="button" onclick="quitarFilaExtraccion(this)" title="Quitar depósito" class="w-10 h-10 text-lg font-bold text-red-700 hover:bg-red-50 rounded cursor-pointer">✕</button>
    `;
    document.getElementById('expExtraccionesContainer').appendChild(fila);
    actualizarTotalExpedicion();
}

function quitarFilaExtraccion(boton) {
    if (document.querySelectorAll('#expExtraccionesContainer .fila-extraccion').length === 1) {
        showToast('La expedición debe salir de al menos un depósito');
        return;
    }
    boton.closest('.fila-extraccion').remove();
    actualizarTotalExpedicion();
}

function leerExtracciones() {
    return [...document.querySelectorAll('#expExtraccionesContainer .fila-extraccion')].map(fila => ({
        depIndex: fila.querySelector('.exp-dep').value,
        cantidad: parseInt(fila.querySelector('.exp-cant').value, 10) || 0
    }));
}

function actualizarTotalExpedicion() {
    const total = leerExtracciones().reduce((suma, x) => suma + x.cantidad, 0);
    document.getElementById('expTotal').textContent = `${total.toLocaleString('es-ES')} L`;
}

function submitExpedicion(e) {
    e.preventDefault();
    const usados = new Set();
    const extracciones = [];
    for (const f of leerExtracciones()) {
        const dep = appState.depositos[parseInt(f.depIndex, 10)];
        if (usados.has(dep.codigo)) {
            showToast(`${dep.codigo} está repetido: ponga sus litros en una sola fila`);
            return;
        }
        if (f.cantidad > dep.ocupacion) {
            showToast(`${dep.codigo} solo tiene ${dep.ocupacion.toLocaleString('es-ES')} L`);
            return;
        }
        usados.add(dep.codigo);
        extracciones.push({ deposito: dep.codigo, cantidad: f.cantidad });
    }

    const datos = {
        transportista: document.getElementById('expChofer').value.trim(),
        dni: document.getElementById('expDni').value.trim().toUpperCase(),
        matricula: document.getElementById('expMatricula').value.trim().toUpperCase(),
        extracciones
    };

    // Al registrarla queda pendiente de firma (si se corrige antes de firmar, se actualiza la misma)
    let exp = appState.currentExpedition;
    if (exp && exp.estado === 'Pendiente') {
        Object.assign(exp, datos);
    } else {
        exp = {
            code: siguienteCodigoExpedicion(),
            ...datos,
            registradaPor: appState.profile.fullName,
            estado: 'Pendiente',
            fechaEnvio: null,
            firma: null,
            documento: null
        };
        appState.expediciones.unshift(exp);
        appState.currentExpedition = exp;
    }
    renderExpediciones();
    renderKpis();
    mostrarFirma(exp);
}

function mostrarFirma(exp) {
    document.getElementById('firmaExpCode').textContent = exp.code;
    document.getElementById('firmaTransportista').textContent = `${exp.transportista} · ${exp.dni}`;
    document.getElementById('firmaResumen').textContent = `${cantidadTotal(exp).toLocaleString('es-ES')} L · ${textoExtracciones(exp)} · ${exp.matricula}`;
    mostrarPasoExpedicion('firma');
    setTimeout(resizeSignatureCanvas, 40);
}

// Retoma una expedición pendiente desde el historial
function retomarExpedicion(code) {
    const exp = appState.expediciones.find(e => e.code === code);
    appState.currentExpedition = exp;
    document.getElementById('expChofer').value = exp.transportista;
    document.getElementById('expDni').value = exp.dni;
    document.getElementById('expMatricula').value = exp.matricula;
    document.getElementById('expExtraccionesContainer').innerHTML = '';
    exp.extracciones.forEach(x => {
        anadirFilaExtraccion();
        const filas = document.querySelectorAll('#expExtraccionesContainer .fila-extraccion');
        const fila = filas[filas.length - 1];
        fila.querySelector('.exp-dep').value = String(appState.depositos.findIndex(d => d.codigo === x.deposito));
        fila.querySelector('.exp-cant').value = x.cantidad;
    });
    actualizarTotalExpedicion();
    mostrarFirma(exp);
    document.getElementById('desktopViewport').scrollTop = 0;
}

// La expedición queda pendiente en el historial y se puede firmar más tarde
function cancelarExpedicion() {
    appState.currentExpedition = null;
    document.getElementById('formExpedicion').reset();
    document.getElementById('expExtraccionesContainer').innerHTML = '';
    anadirFilaExtraccion();
    mostrarPasoExpedicion('vacio');
}

/* Firma HTML5 Canvas */
let sigCanvas, sigCtx, sigDrawing = false, sigHasStrokes = false;

function initSignatureCanvas() {
    sigCanvas = document.getElementById('signatureCanvas');
    if (!sigCanvas) return;
    sigCtx = sigCanvas.getContext('2d');

    sigCanvas.addEventListener('mousedown', (e) => {
        sigDrawing = true;
        sigHasStrokes = true;
        const pos = getCanvasPos(e);
        sigCtx.beginPath();
        sigCtx.moveTo(pos.x, pos.y);
    });
    sigCanvas.addEventListener('mousemove', (e) => {
        if (!sigDrawing) return;
        const pos = getCanvasPos(e);
        sigCtx.lineTo(pos.x, pos.y);
        sigCtx.stroke();
    });
    window.addEventListener('mouseup', () => { sigDrawing = false; });

    sigCanvas.addEventListener('touchstart', (e) => {
        e.preventDefault();
        sigDrawing = true;
        sigHasStrokes = true;
        const pos = getCanvasPos(e.touches[0]);
        sigCtx.beginPath();
        sigCtx.moveTo(pos.x, pos.y);
    }, { passive: false });
    sigCanvas.addEventListener('touchmove', (e) => {
        e.preventDefault();
        if (!sigDrawing) return;
        const pos = getCanvasPos(e.touches[0]);
        sigCtx.lineTo(pos.x, pos.y);
        sigCtx.stroke();
    }, { passive: false });
    sigCanvas.addEventListener('touchend', () => { sigDrawing = false; });
}

function getCanvasPos(evt) {
    const rect = sigCanvas.getBoundingClientRect();
    return { x: evt.clientX - rect.left, y: evt.clientY - rect.top };
}

function resizeSignatureCanvas() {
    if (!sigCanvas || !sigCtx) return;
    const rect = sigCanvas.getBoundingClientRect();
    sigCanvas.width = rect.width || 420;
    sigCanvas.height = rect.height || 144;
    sigCtx.lineWidth = 2.2;
    sigCtx.lineCap = 'round';
    sigCtx.strokeStyle = '#1A1A1A';
    sigHasStrokes = false;
}

function clearSignatureCanvas() {
    if (!sigCtx || !sigCanvas) return;
    sigCtx.clearRect(0, 0, sigCanvas.width, sigCanvas.height);
    sigHasStrokes = false;
}

function confirmSignatureAndGenerateDoc() {
    const exp = appState.currentExpedition;
    if (!exp) {
        showToast('Registre primero la expedición');
        return;
    }
    if (!sigHasStrokes) {
        showToast('Falta la firma del transportista');
        return;
    }
    exp.estado = 'Firmada';
    exp.firma = sigCanvas.toDataURL('image/png');
    exp.documento = { numero: exp.code.replace('EXP', 'DOC'), fechaGeneracion: ahora() };
    renderExpediciones();
    renderKpis();

    document.getElementById('docCodeBadge').textContent = exp.documento.numero;
    document.getElementById('docFechaGeneracion').textContent = `Generado el ${formatoFecha(exp.documento.fechaGeneracion)}`;
    document.getElementById('docTransportista').textContent = `${exp.transportista} · ${exp.dni}`;
    document.getElementById('docMatricula').textContent = exp.matricula;
    document.getElementById('docDeposito').innerHTML = exp.extracciones.map(x => `${x.deposito}: ${x.cantidad.toLocaleString('es-ES')} L`).join('<br>');
    document.getElementById('docLitros').textContent = `${cantidadTotal(exp).toLocaleString('es-ES')} L`;
    document.getElementById('docChofer').textContent = exp.transportista;
    document.getElementById('docSignatureImg').src = exp.firma;
    mostrarPasoExpedicion('documento');
}

// Firmada -> enviada: el transportista sale de la almazara
function enviarExpedicion(exp) {
    const falta = exp.extracciones.find(x => appState.depositos.find(d => d.codigo === x.deposito).ocupacion < x.cantidad);
    if (falta) {
        showToast(`${falta.deposito} ya no tiene ${falta.cantidad.toLocaleString('es-ES')} L`);
        return false;
    }
    // Se descuenta de cada depósito lo que se ha extraído
    exp.extracciones.forEach(x => {
        const dep = appState.depositos.find(d => d.codigo === x.deposito);
        dep.ocupacion -= x.cantidad;
        if (dep.ocupacion === 0) {
            dep.lotes = [];
            dep.esMezcla = false;
            dep.comentariosMezcla = '';
        }
    });
    exp.estado = 'Enviada';
    exp.fechaEnvio = ahora();
    renderTodo();
    openDepositDetail(appState.selectedDepositIndex);
    recordOperation(`Expedición ${exp.code} enviada (${cantidadTotal(exp).toLocaleString('es-ES')} L)`);
    return true;
}

function finishExpedicion() {
    const exp = appState.currentExpedition;
    if (!exp || exp.estado !== 'Firmada') {
        showToast('La expedición tiene que estar firmada antes de enviarla');
        return;
    }
    if (enviarExpedicion(exp)) abrirNuevaExpedicion();
}

function confirmarSalida(code) {
    enviarExpedicion(appState.expediciones.find(e => e.code === code));
}

/* Gestión de usuarios */
function renderStaffUsers() {
    document.getElementById('usuariosListContainer').innerHTML = appState.staffUsers.map((u, idx) => {
        const estadoBadge = u.activo
            ? '<span class="inline-flex items-center gap-1 text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>Activo</span>'
            : '<span class="inline-flex items-center gap-1 text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-neutral-200 text-neutral-600"><span class="w-1.5 h-1.5 rounded-full bg-neutral-400"></span>Inactivo</span>';
        return `
            <div class="profile-input-box flex items-center justify-between">
                <div>
                    <div class="flex items-center gap-2">
                        <strong class="text-sm text-[#111827]">${u.nombreCompleto}</strong>
                        <span class="text-xs text-neutral-500">@${u.nombreUsuario}</span>
                        ${estadoBadge}
                    </div>
                    <span class="text-xs text-[#6B7280]">Rol: <strong>${u.rol}</strong> · PIN: ${u.pin} · ${u.email} · ${u.numeroTelefono}</span>
                </div>
                <button onclick="openUserForm(${idx})" class="px-3 py-1.5 bg-white border border-blue-200 text-[#0D6EFD] text-xs font-semibold rounded-lg hover:bg-blue-50 cursor-pointer">
                    Editar
                </button>
            </div>
        `;
    }).join('');
}

function openUserForm(idx) {
    const title = document.getElementById('userFormTitle');
    const idxInput = document.getElementById('staffEditIndex');

    if (idx === null || idx === undefined) {
        title.textContent = 'Crear Nuevo Usuario';
        idxInput.value = '';
        document.getElementById('staffFullName').value = '';
        document.getElementById('staffUserName').value = '';
        document.getElementById('staffEmail').value = '';
        document.getElementById('staffPhone').value = '';
        document.getElementById('staffPin').value = '';
        document.getElementById('staffRole').value = 'operarioPatio';
        document.getElementById('staffPassword').required = true;
        document.getElementById('staffPassword').placeholder = 'Contraseña inicial';
    } else {
        const u = appState.staffUsers[idx];
        title.textContent = `Editar Usuario · ${u.nombreCompleto}`;
        idxInput.value = String(idx);
        document.getElementById('staffFullName').value = u.nombreCompleto;
        document.getElementById('staffUserName').value = u.nombreUsuario;
        document.getElementById('staffEmail').value = u.email;
        document.getElementById('staffPhone').value = u.numeroTelefono;
        document.getElementById('staffPin').value = u.pin;
        document.getElementById('staffRole').value = u.rol;
        document.getElementById('staffPassword').required = false;
        document.getElementById('staffPassword').placeholder = 'Dejar vacío para no cambiarla';
    }
    document.getElementById('staffPassword').value = '';
}

function saveStaffUser(e) {
    e.preventDefault();
    const idxStr = document.getElementById('staffEditIndex').value;
    const actual = idxStr === '' ? null : appState.staffUsers[parseInt(idxStr, 10)];
    const userObj = {
        nombreCompleto: document.getElementById('staffFullName').value.trim(),
        nombreUsuario: document.getElementById('staffUserName').value.trim(),
        email: document.getElementById('staffEmail').value.trim(),
        numeroTelefono: document.getElementById('staffPhone').value.trim(),
        pin: document.getElementById('staffPin').value.trim(),
        rol: document.getElementById('staffRole').value,
        contrasenya: document.getElementById('staffPassword').value || (actual ? actual.contrasenya : ''),
        // Activo no se edita: depende de si el usuario tiene la sesión iniciada
        activo: actual ? actual.activo : false
    };

    if (!/^\d{4}$/.test(userObj.pin)) {
        showToast('El PIN debe tener 4 dígitos');
        return;
    }
    if (appState.staffUsers.some(u => u !== actual && u.pin === userObj.pin)) {
        showToast('Ese PIN ya lo usa otro usuario');
        return;
    }
    if (appState.staffUsers.some(u => u !== actual && u.nombreUsuario.toLowerCase() === userObj.nombreUsuario.toLowerCase())) {
        showToast('Ese nombre de usuario ya existe');
        return;
    }

    if (actual) {
        const eraYo = appState.profile && actual.nombreUsuario === appState.profile.userName;
        Object.assign(actual, userObj);
        if (eraYo) cargarPerfil(actual);
        recordOperation(`Usuario ${userObj.nombreCompleto} actualizado`);
    } else {
        appState.staffUsers.push(userObj);
        recordOperation(`Usuario ${userObj.nombreCompleto} creado`);
    }
    renderStaffUsers();
    openUserForm(null);
}

/* Alertas e incidencias */
// Usuario con la sesión de oficina abierta (null si no hay sesión)
function usuarioActual() {
    return appState.profile ? appState.profile.userName : null;
}

function misAlertas() {
    return appState.profile ? incidencias.alertasDeUsuario(appState.profile.userName) : [];
}

function renderAlertas() {
    const alertas = misAlertas();
    const sideBadge = document.getElementById('sidebarAlertCount');
    sideBadge.textContent = alertas.length;
    sideBadge.classList.toggle('hidden', alertas.length === 0);

    document.getElementById('alertasContainer').innerHTML = alertas.length ? alertas.map(al => {
        const badge = al.gravedad === 'critica' ? 'bg-red-100 text-red-800' :
                      al.gravedad === 'media' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800';
        return `
            <div class="m3-filled-box p-3.5 space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                    <strong class="text-sm text-[#1F1E22]">${al.title}</strong>
                    <span class="text-[10.5px] font-bold px-2 py-0.5 rounded uppercase ${badge}">${al.gravedad}</span>
                </div>
                <p class="text-xs text-[#49454F]">${al.detail}</p>
                <div class="flex items-center justify-between gap-2">
                    <span class="text-[11px] text-neutral-500">${formatoFecha(al.fechaHora)} · ${al.incidencia}</span>
                    <button onclick="eliminarAlerta(${al.id})" class="text-xs font-bold underline text-red-700 cursor-pointer">Eliminar</button>
                </div>
            </div>
            </div>
        `;
    }).join('') : '<p class="text-sm text-neutral-500">No tiene alertas.</p>';
			document.getElementById('tabCountAlertas').textContent = alertas.length;
}
		
// Solo se borra la alerta del usuario que la elimina (la incidencia se queda)
function eliminarAlerta(id) {
    const { aplicada } = operar('gestionIncidencias.eliminarAlerta', [id, usuarioActual()], 'Eliminar alerta');
    renderAlertas();
    renderKpis();
    recordOperation('Alerta eliminada', aplicada);
}

function mostrarPestanaAlertas(pestana) {
    ['alertas', 'incidencias'].forEach(p => {
        document.getElementById(`panel-${p}`).classList.toggle('hidden', p !== pestana);
        const tab = document.getElementById(`tab-${p}`);
        tab.classList.toggle('bg-neutral-900', p === pestana);
        tab.classList.toggle('text-white', p === pestana);
        tab.classList.toggle('bg-white', p !== pestana);
        tab.classList.toggle('text-neutral-700', p !== pestana);
    });
}

function verPestanaAlertas(pestana) {
    navigateDesktop('alertas');
    mostrarPestanaAlertas(pestana);
}

// OPSIS-017: recursos de la planta que se pueden elegir según la zona (como máximo uno)
function actualizarRecursoIncidencia() {
    const zona = document.getElementById('incZona').value;
    const box = document.getElementById('incRecursoBox');
    const select = document.getElementById('incRecurso');
    const label = document.getElementById('incRecursoLabel');
    const opciones = incidencias.obtenerDatosFormularioIncidencia().recursosPorZona[zona] ?? [];
    const etiquetas = { Tolva: 'Tolva afectada', 'Molturación': 'Línea / proceso afectado', 'Depósito': 'Depósito afectado' };
    if (etiquetas[zona]) label.textContent = etiquetas[zona];
    box.classList.toggle('hidden', opciones.length === 0);
    select.required = opciones.length > 0;
    select.innerHTML = '<option value="" disabled selected>Seleccione…</option>' +
        opciones.map(o => `<option value="${o.valor}">${o.texto}</option>`).join('');
}

function recursoIncidencia(inc) {
    if (inc.tolva) return inc.tolva;
    if (inc.proceso) return `${inc.proceso} · ${nombreLinea(inc.linea)}`;
    if (inc.linea) return nombreLinea(inc.linea);
    if (inc.deposito) return inc.deposito;
    return '';
}

function renderIncidencias() {
    document.getElementById('incidenciasListContainer').innerHTML = appState.incidencias.map(inc => {
        const resuelta = Boolean(inc.fechaHoraResolucion);
        const badge = resuelta ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800';
        const origenBadge = inc.origen === 'Automática' ? 'bg-violet-100 text-violet-800' : 'bg-neutral-200 text-neutral-800';
        const origen = inc.origen === 'Automática' ? 'Automática' : `Manual (registrada por ${inc.autor})`;
        return `
            <div class="m3-filled-box p-3.5 flex items-center justify-between gap-4">
                <div>
                    <div class="flex flex-wrap items-center gap-2">
                        <span class="text-xs font-mono font-bold text-[#49454F]">${inc.id}</span>
                        <span class="text-[10.5px] font-bold px-2 py-0.5 rounded ${badge}">${resuelta ? 'Resuelta' : 'Abierta'}</span>
                        <span class="text-[10.5px] font-bold px-2 py-0.5 rounded ${origenBadge}">${inc.origen}</span>
                        ${recursoIncidencia(inc) ? `<span class="text-[10.5px] font-mono font-bold px-2 py-0.5 rounded bg-white text-neutral-700">${recursoIncidencia(inc)}</span>` : ''}
                    </div>
                    <p class="text-sm font-bold text-[#1F1E22] mt-1">${inc.tipo} · Zona: ${inc.zona}</p>
                    <p class="text-xs text-[#49454F] mt-0.5">${inc.descripcion}</p>
                    <p class="text-[11px] text-neutral-500 mt-1">${formatoFecha(inc.fechaHoraIncidencia)}${resuelta ? ` · Resuelta el ${formatoFecha(inc.fechaHoraResolucion)}` : ''} · ${origen}</p>
                </div>
                ${resuelta ? '' : `<button onclick="toggleIncidentResolved('${inc.id}')" class="m3-filled-btn px-3.5 shrink-0">MARCAR RESUELTA</button>`}
            </div>
        `;
    }).join('');
			            document.getElementById('tabCountIncidencias').textContent = appState.incidencias.filter(i => !i.fechaHoraResolucion).length;
}

function leerFormularioIncidencia() {
    return {
        tipo: document.getElementById('incTipo').value,
        zona: document.getElementById('incZona').value,
        gravedad: document.getElementById('incGravedad').value,
        recurso: document.getElementById('incRecurso').value,
        descripcion: document.getElementById('incDesc').value,
        resuelta: document.getElementById('incResuelta').checked
    };
}

const CAMPOS_FORMULARIO_INCIDENCIA = { tipo: 'incTipo', zona: 'incZona', gravedad: 'incGravedad', recurso: 'incRecurso', descripcion: 'incDesc' };

// REGN-010: si el recurso ya tiene una incidencia abierta, se pregunta qué hacer
async function preguntarIncidenciaAbierta(abiertas) {
    const [masReciente] = abiertas;
    const lista = abiertas.map(i => `${i.id} · ${i.tipo} (${formatoFecha(i.fechaHoraIncidencia)})`).join(', ');
    const respuesta = await mostrarDialogo({
        titulo: `${incidencias.textoRecurso(masReciente)} ya tiene una incidencia abierta`,
        parrafos: [
            `Incidencia abierta: ${lista}.`,
            'Un recurso solo puede tener una incidencia abierta a la vez. ¿Quiere añadir estos datos a la incidencia abierta o cerrarla y registrar la nueva?'
        ],
        botones: [
            { valor: 'actualizar', texto: `Actualizar ${masReciente.id}`, principal: true },
            { valor: 'cerrar', texto: abiertas.length > 1 ? 'Cerrar las abiertas y registrar esta' : `Cerrar ${masReciente.id} y registrar esta` }
        ]
    });
    return respuesta ? respuesta.valor : null;
}

// CU-002: prepara el resumen (OPSIS-018), avisa si hay una incidencia abierta y registra (OPSIS-019)
async function submitIncidencia(e) {
    e.preventDefault();
    const form = e.target;
    const datos = leerFormularioIncidencia();
    try {
        const { incidenciasAbiertas } = incidencias.prepararResumenIncidencia(datos, usuarioActual());
        let mensaje;
        if (incidenciasAbiertas.length) {
            const decision = await preguntarIncidenciaAbierta(incidenciasAbiertas);
            if (!decision) return;
            if (decision === 'actualizar') {
                const { incidencia } = operar('gestionIncidencias.actualizarIncidencia', [incidenciasAbiertas[0].id, datos, usuarioActual()], `Actualizar ${incidenciasAbiertas[0].id}`).resultado;
                mensaje = `Incidencia ${incidencia.id} actualizada y alerta emitida`;
            } else {
                const { incidencia, cerradas } = operar('gestionIncidencias.registrarIncidencia', [datos, null, usuarioActual(), { cerrarAbiertas: true }], `Incidencia ${datos.tipo} en ${datos.zona}`).resultado;
                mensaje = `${cerradas.join(', ')} ${cerradas.length > 1 ? 'cerradas' : 'cerrada'}. Incidencia ${incidencia.id} registrada${incidencia.fechaHoraResolucion ? ' (resuelta)' : ''} y alerta emitida`;
            }
        } else {
            const { incidencia } = operar('gestionIncidencias.registrarIncidencia', [datos, null, usuarioActual()], `Incidencia ${datos.tipo} en ${datos.zona}`).resultado;
            mensaje = incidencia.fechaHoraResolucion
                ? `Incidencia ${incidencia.id} registrada (resuelta) y alerta emitida`
                : `Incidencia ${incidencia.id} registrada y alerta emitida`;
        }
        if (sinConexion.estaSinConexion()) mensaje = 'Incidencia guardada localmente';
        renderIncidencias();
        renderAlertas();
        renderKpis();
        form.reset();
        actualizarRecursoIncidencia();
        recordOperation(mensaje, !sinConexion.estaSinConexion());
    } catch (error) {
        if (error instanceof ErrorNegocio && error.detalles.campos) {
            marcarCamposInvalidos(error.detalles.campos.map(c => CAMPOS_FORMULARIO_INCIDENCIA[c]));
        }
        showToast(mensajeDeError(error));
    }
}

function toggleIncidentResolved(id) {
    try {
        const { aplicada, resultado: inc } = operar('gestionIncidencias.cerrarIncidencia', [id, usuarioActual()], `Resolver ${id}`);
        renderIncidencias();
        renderKpis();
        recordOperation(`Incidencia ${inc.id} resuelta`, aplicada);
    } catch (error) {
        showToast(mensajeDeError(error));
    }
}

/* Mi perfil y sesión (en la oficina se entra con usuario y contraseña) */
function cargarPerfil(u) {
    appState.profile = { fullName: u.nombreCompleto, userName: u.nombreUsuario, email: u.email, phone: u.numeroTelefono, pin: u.pin, role: u.rol };
    document.getElementById('sidebarUserName').textContent = u.nombreCompleto;
    document.getElementById('sidebarInitials').textContent = iniciales(u.nombreCompleto);
    document.getElementById('profileInitials').textContent = iniciales(u.nombreCompleto);
    document.getElementById('profileDisplayName').textContent = u.nombreCompleto;
    document.getElementById('profileDisplaySub').textContent = `${u.email} | +34 ${u.numeroTelefono} | rol: ${u.rol}`;
    document.getElementById('editFullName').value = u.nombreCompleto;
    document.getElementById('editUserName').value = u.nombreUsuario;
    document.getElementById('editEmail').value = u.email;
    document.getElementById('editPhone').value = u.numeroTelefono;
    document.getElementById('editPin').value = u.pin;
    document.getElementById('editPassword').value = '';
}

function toggleNotifications() {
    appState.notificationsEnabled = !appState.notificationsEnabled;
    const el = document.getElementById('notifStatusText');
    el.textContent = appState.notificationsEnabled ? 'ACTIVADAS' : 'DESACTIVADAS';
    el.className = appState.notificationsEnabled ? 'text-[#1D74F5] font-bold' : 'text-neutral-400 font-bold';
    showToast(`Notificaciones ${appState.notificationsEnabled ? 'activadas' : 'desactivadas'}`);
}

function saveProfileChanges(e) {
    e.preventDefault();
    const user = appState.staffUsers.find(u => u.nombreUsuario === appState.profile.userName);
    const datos = {
        nombreCompleto: document.getElementById('editFullName').value.trim(),
        nombreUsuario: document.getElementById('editUserName').value.trim(),
        email: document.getElementById('editEmail').value.trim(),
        numeroTelefono: document.getElementById('editPhone').value.trim(),
        pin: document.getElementById('editPin').value.trim()
    };

    if (!/^\d{4}$/.test(datos.pin)) {
        showToast('El PIN debe tener 4 dígitos');
        return;
    }
    if (appState.staffUsers.some(u => u !== user && u.pin === datos.pin)) {
        showToast('Ese PIN no está disponible');
        return;
    }

    const nuevaContrasenya = document.getElementById('editPassword').value;
    if (nuevaContrasenya) datos.contrasenya = nuevaContrasenya;
    Object.assign(user, datos);
    cargarPerfil(user);
    renderStaffUsers();
    recordOperation('Perfil actualizado');
}

function openLoginModal() {
    document.getElementById('loginError').classList.add('hidden');
    document.getElementById('loginModal').classList.remove('hidden');
}

// Acceso de oficina: usuario o correo y contraseña, solo para el gerente
function handleDesktopLogin(e) {
    e.preventDefault();
    const error = document.getElementById('loginError');
    let user;
    try {
        user = usuarios.comprobarAccesoOficina(document.getElementById('loginUser').value, document.getElementById('loginPass').value);
    } catch (fallo) {
        error.textContent = mensajeDeError(fallo);
        error.classList.remove('hidden');
        return;
    }
    operar('usuarios.abrirSesion', [user.nombreUsuario], `Inicio de sesión de ${user.nombreCompleto}`);
    cargarPerfil(user);
    renderStaffUsers();
    renderAlertas();
    renderKpis();
    document.getElementById('loginModal').classList.add('hidden');
    showToast(`Bienvenido, ${user.nombreCompleto}`);
}

function logoutSession() {
    if (appState.profile) operar('usuarios.cerrarSesion', [appState.profile.userName], 'Cierre de sesión');
    renderStaffUsers();
    appState.profile = null;
    renderAlertas();
    document.getElementById('sidebarUserName').textContent = 'Sin sesión';
    document.getElementById('sidebarInitials').textContent = '—';
    document.getElementById('loginPass').value = '';
    navigateDesktop('resumen');
    openLoginModal();
    showToast('Sesión cerrada');
}

// ---------------------------------------------------------------------------
// Datos compartidos: botón de restablecer y cambios hechos en otra pestaña
// ---------------------------------------------------------------------------

function restablecerDatosDemo() {
    restablecerDatosDemostracion();
}

// Conexión real del navegador: si se pierde la red, se trabaja sin conexión y al volver se sincroniza
window.addEventListener('offline', () => desconectar('red'));
window.addEventListener('online', () => {
    if (sinConexion.estaSinConexion() && desconexionPorRed) reconectar();
});
sinConexion.alCambiar(motivo => {
    if (motivo === 'cambiosDescartados') {
        refrescarPantalla();
        showToast('Esta acción todavía no se puede hacer sin conexión: no se ha guardado');
    }
});

iniciarSincronizacion({
    alCambiarFuera() {
        renderTodo();
        showToast('Datos actualizados desde otra pestaña');
    }
});

// Los atributos onclick, onsubmit... del HTML llaman a estas funciones.
// Cada llamada guarda los datos en localStorage si han cambiado.
exponerManejadores({
    abrirNuevaExpedicion, abrirTrazabilidad, actualizarRecursoIncidencia, actualizarTotalExpedicion,
    anadirFilaExtraccion, cancelarExpedicion, clearSignatureCanvas, confirmSignatureAndGenerateDoc,
    confirmarSalida, eliminarAlerta, exportarTrazabilidad, finishExpedicion, handleDesktopLogin,
    logoutSession, mostrarPestanaAlertas, navigateDesktop, openDepositDetail, openUserForm, quitarFilaExtraccion,
    restablecerDatosDemo, retomarExpedicion, saveProfileChanges, saveStaffUser, showToast,
    submitExpedicion, submitIncidencia, submitTrasvase, syncOleoestepaQR, toggleIncidentResolved,
    toggleNotifications, toggleOfflineMode, updateTrasvasePreview, verDeposito, verPestanaAlertas
});

// Un botón del HTML lee appState.selectedDepositIndex
window.appState = appState;
