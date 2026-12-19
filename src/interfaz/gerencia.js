/**
 * Interfaz de gerencia (gerencia.html): panel de oficina del gerente.
 *
 * Código de interfaz del prototipo validado, movido a un módulo ES. Los datos
 * de dominio son los del almacén compartido con index.html y se guardan en
 * localStorage; appState solo guarda aquí el estado de la pantalla.
 */
import { COOPERATIVA } from '../config.js';
import { obtenerAlmacen } from '../datos/persistencia.js';
import {
    exponerManejadores,
    iniciarSincronizacion,
    restablecerDatosDemostracion,
    vincularDatosCompartidos,
} from './comun.js';

const almacen = obtenerAlmacen();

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
    isOffline: false,
    offlineQueue: [],
    notificationsEnabled: true,
    selectedDepositIndex: 0,
    trazabilidadDeposito: 0,
    currentExpedition: null,
    profile: null,
    selectedProcesoCodigo: null,
    faseEditando: null
}, almacen);

const ETIQUETAS = {
    hojiblanca: 'Hojiblanca', picual: 'Picual', arbequina: 'Arbequina', manzanilla: 'Manzanilla',
    lechin: 'Lechín', arbosana: 'Arbosana', picuda: 'Picuda', picoLimon: 'Pico Limón',
    vuelo: 'Vuelo', suelo: 'Suelo', afectadaEnfermedades: 'Afectada por enfermedades',
    ecologico: 'Ecológico', aceitunaProduccionIntegrada: 'Producción Integrada',
    verdePremium: 'Verde Premium', maduro: 'Maduro',
    molienda: 'Molienda', batido: 'Batido', centrifugadoHorizontal: 'Centrifugado horizontal',
    centrifugadoVertical: 'Centrifugado vertical', decantacion: 'Decantación',
    masa: 'Masa', liquidoAceiteAgua: 'Líquido aceite-agua', alperujo: 'Alperujo'
};


const FASES_PROCESO = [
    { id: 'molienda',        tipo: 'molienda',               producto: 'masa',              rama: 'principal', requiere: null },
    { id: 'batido',          tipo: 'batido',                 producto: 'masa',              rama: 'principal', requiere: 'molienda' },
    { id: 'centHorMasa',     tipo: 'centrifugadoHorizontal', producto: 'masa',              rama: 'principal', requiere: 'batido' },
    { id: 'centVertical',    tipo: 'centrifugadoVertical',   producto: 'liquidoAceiteAgua', rama: 'aceite',    requiere: 'centHorMasa' },
    { id: 'decantacion',     tipo: 'decantacion',            producto: 'liquidoAceiteAgua', rama: 'aceite',    requiere: 'centVertical' },
    { id: 'batidoAlperujo',  tipo: 'batido',                 producto: 'alperujo',          rama: 'alperujo',  requiere: 'centHorMasa' },
    { id: 'centHorAlperujo', tipo: 'centrifugadoHorizontal', producto: 'alperujo',          rama: 'alperujo',  requiere: 'batidoAlperujo' }
];

const FASES_CON_PARAMETROS = ['batido', 'centHorMasa', 'centVertical', 'centHorAlperujo'];
const CENTRIFUGADOS_HORIZONTALES = ['centHorMasa', 'centHorAlperujo'];

function ahora() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function siguienteTurno(linea) {
    const turnos = appState.procesos.filter(p => p.linea === linea).map(p => p.turno);
    return turnos.length ? Math.max(...turnos) + 1 : 1;
}

function nombreLinea(codigo) {
    const linea = appState.lineas.find(l => l.codigo === codigo);
    return linea ? linea.nombre : codigo;
}

function getProceso(codigo) {
    return appState.procesos.find(p => p.codigo === codigo);
}

function getFase(p, id) {
    return p.fases.find(f => f.id === id);
}

function definicionFase(id) {
    return FASES_PROCESO.find(f => f.id === id);
}

function nombreFase(fase) {
    return `${ETIQUETAS[fase.tipo]} (${ETIQUETAS[fase.producto]})`;
}


// Otro proceso de la misma línea que tiene esta fase en marcha
function procesoQueOcupaFase(p, faseId) {
    return appState.procesos.find(otro => {
        if (otro === p || otro.linea !== p.linea || otro.fechaFin) return false;
        const f = getFase(otro, faseId);
        return f.fechaInicio && !f.fechaFin;
    });
}

function crearProceso(linea) {
    const proceso = {
        codigo: `PROC-${String(appState.contadorProceso).padStart(3, '0')}`,
        linea,
        turno: siguienteTurno(linea),
        fechaInicio: null,
        fechaFin: null,
        vaciados: [],
        fases: FASES_PROCESO.map(f => ({ id: f.id, tipo: f.tipo, producto: f.producto, fechaInicio: null, fechaFin: null, parametros: [] })),
        alperujoOmitido: false,
        lotesAceite: [],
        lotesAlperujo: []
    };
    appState.contadorProceso++;
    appState.procesos.unshift(proceso);
    return proceso;
}

function estadoProceso(p) {
    if (p.fechaFin) return 'Finalizado';
    if (!p.fechaInicio) return 'Sin empezar';
    return 'En curso';
}

function claseEstadoProceso(estado) {
    if (estado === 'Finalizado') return 'bg-emerald-100 text-emerald-800';
    if (estado === 'En curso') return 'bg-amber-100 text-amber-800';
    return 'bg-neutral-200 text-neutral-700';
}

function estadoFase(p, fase) {
    const def = definicionFase(fase.id);
    if (def.rama === 'alperujo' && p.alperujoOmitido) return 'omitida';
    if (fase.fechaFin) return 'finalizada';
    if (fase.fechaInicio) return 'enCurso';
    if (p.fechaFin) return 'bloqueada';
    if (def.requiere && !getFase(p, def.requiere).fechaFin) return 'bloqueada';
    if (procesoQueOcupaFase(p, fase.id)) return 'ocupada';
    return 'disponible';
}


function ultimoParametro(fase, tipo) {
    const lista = fase.parametros.filter(par => par.tipo === tipo);
    return lista[lista.length - 1];
}

// Pasa '2026-11-13 08:40' a '13/11/2026 08:40'
function formatoFecha(fecha) {
    if (!fecha) return '';
    const [dia, hora] = fecha.split(' ');
    const [anyo, mes, d] = dia.split('-');
    return `${d}/${mes}/${anyo} ${hora}`;
}

function textoHorario(inicio, fin) {
    if (!inicio) return '';
    if (!fin) return `Empezó el ${formatoFecha(inicio)}`;
    const mismoDia = inicio.split(' ')[0] === fin.split(' ')[0];
    return `${formatoFecha(inicio)} → ${mismoDia ? fin.split(' ')[1] : formatoFecha(fin)}`;
}


function resumenParametros(fase) {
    if (fase.id === 'batido') {
        const talco = ultimoParametro(fase, 'Talco');
        const temp = ultimoParametro(fase, 'Temperatura');
        const textoTalco = talco ? (talco.anyadeDosis ? `${talco.cantidad} kg` : 'no') : '—';
        const textoTemp = temp ? `${temp.temperaturaMasa} ºC` : '—';
        return `Talco: ${textoTalco} · Temperatura de la masa: ${textoTemp}`;
    }
    if (fase.id === 'centVertical') {
        const cent = ultimoParametro(fase, 'Centrifugado');
        const agua = ultimoParametro(fase, 'Agua');
        return `Velocidad: ${cent ? `${cent.velocidad} rpm` : '—'} · Agua: ${agua ? `${agua.cantidad} L a ${agua.temperatura} ºC` : '—'}`;
    }
			if (CENTRIFUGADOS_HORIZONTALES.includes(fase.id)) {
        const cent = ultimoParametro(fase, 'Centrifugado');
        return `Velocidad: ${cent ? `${cent.velocidad} rpm` : '—'}`;
    }
    return '';
}


window.addEventListener('DOMContentLoaded', () => {
    // Los procesos y alertas de ejemplo ya vienen en los datos de demostración (src/datos/semilla.js)
    renderTodo();
    openDepositDetail(0);
    initSignatureCanvas();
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
function toggleOfflineMode() {
    appState.isOffline = !appState.isOffline;
    const btn = document.getElementById('offlineToggleBtn');
    const dot = document.getElementById('offlineDot');
    const label = document.getElementById('offlineLabel');

    if (appState.isOffline) {
        btn.className = 'flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-100 border border-amber-400 text-amber-900 text-xs font-semibold cursor-pointer transition';
        dot.className = 'w-2.5 h-2.5 rounded-full bg-amber-500';
        label.textContent = 'Offline (guardado local)';
        showToast('Sin conexión: los cambios se guardan en local');
    } else {
        btn.className = 'flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-semibold cursor-pointer transition';
        dot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-500';
        label.textContent = 'Online';
        if (appState.offlineQueue.length > 0) {
            const count = appState.offlineQueue.length;
            appState.offlineQueue = [];
            updateSyncBadge();
            showToast(`Conexión recuperada: ${count} registro(s) sincronizados`);
        } else {
            showToast('Conexión restablecida');
        }
    }
}

function recordOperation(description) {
    if (appState.isOffline) {
        appState.offlineQueue.push(description);
        updateSyncBadge();
        showToast(`Guardado localmente (Offline): ${description}`);
    } else {
        showToast(description);
    }
}

function updateSyncBadge() {
    const badge = document.getElementById('syncQueueBadge');
    if (appState.offlineQueue.length > 0) {
        badge.textContent = `${appState.offlineQueue.length} pendientes`;
        badge.classList.remove('hidden');
    } else {
        badge.classList.add('hidden');
    }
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

// Todo lo que ha acabado en un depósito: procesos, recepciones, agricultores, incidencias...
function datosTrazabilidad(dep) {
    // El propio depósito y los depósitos de los que ha recibido aceite por trasvase
    const codigos = [];
    const pendientes = [dep.codigo];
    while (pendientes.length) {
        const codigo = pendientes.shift();
        if (codigos.includes(codigo)) continue;
        codigos.push(codigo);
        const d = appState.depositos.find(x => x.codigo === codigo);
        (d && d.trasvasesRecibidos ? d.trasvasesRecibidos : []).forEach(t => pendientes.push(t.desde));
    }

    const procesos = appState.procesos.filter(p => p.lotesAceite.some(l => codigos.includes(l.deposito)));
    const lotesTolva = procesos.flatMap(p => p.vaciados.map(v => `${v.tolva}|${v.lote}`));
    const recepciones = appState.recepciones.filter(r => r.asignaciones.some(a => lotesTolva.includes(`${a.tolva}|${a.lote}`)));
    const incidencias = appState.incidencias.filter(i => procesos.some(p => p.codigo === i.proceso));
    const lotesSinTraza = dep.lotes.filter(l => !/LA-\d{4}-\d+/.test(l));

    return { codigos, procesos, recepciones, incidencias, lotesSinTraza };
}

function renderTrazabilidad() {
    const container = document.getElementById('trazabilidadContainer');
    if (!container) return;
    const dep = appState.depositos[appState.trazabilidadDeposito];
    if (!dep) {
        container.innerHTML = '<p class="text-[12px] text-[#49454F] text-center">Elija un depósito en «Depósitos» y pulse «Informe de trazabilidad».</p>';
        return;
    }

    const t = datosTrazabilidad(dep);
    const seccion = (titulo, contenido) => `
        <div class="bg-white border border-neutral-200 rounded-2xl p-5 space-y-2.5">
            <h2 class="text-[14px] font-bold text-black">${titulo}</h2>
            ${contenido}
        </div>`;
    const vacio = texto => `<p class="text-[12px] text-[#49454F]">${texto}</p>`;
    const item = (titulo, lineas) => `
        <div class="m3-filled-box px-3 py-2 space-y-0.5">
            <p class="text-[12.5px] font-bold text-[#1F1E22]">${titulo}</p>
            ${lineas.filter(Boolean).map(l => `<p class="text-[11.5px] text-[#49454F] leading-snug">${l}</p>`).join('')}
        </div>`;

    // 1. Agricultores que han aportado la aceituna
    const porAgricultor = {};
    t.recepciones.forEach(r => {
        const a = porAgricultor[r.agricultor] || (porAgricultor[r.agricultor] = { kg: 0, parcelas: new Set(), vales: [] });
        a.kg += r.kgAceituna;
        a.parcelas.add(`Pol. ${r.poligono} · Parc. ${r.numeroParcela} (${r.municipio})`);
        a.vales.push(r.numVale);
    });
    const agricultores = Object.keys(porAgricultor).length
        ? Object.entries(porAgricultor).map(([nombre, a]) => item(nombre, [
            `${a.kg.toLocaleString('es-ES')} kg de aceituna · Vales: ${a.vales.join(', ')}`,
            [...a.parcelas].join(' · ')
        ])).join('')
        : vacio('No hay recepciones registradas en el sistema para el aceite de este depósito.');

    // 2. Recepciones
    const recepciones = t.recepciones.length
        ? t.recepciones.map(r => item(`${r.numVale} · ${formatoFecha(r.fechaInicio)}`, [
            r.agricultor,
            `${ETIQUETAS[r.variedad]} · ${ETIQUETAS[r.calidad]}${r.tipoProduccion ? ` · ${ETIQUETAS[r.tipoProduccion]}` : ''} · ${ETIQUETAS[r.madurez]}`,
            `${r.kgAceituna.toLocaleString('es-ES')} kg · Transportista: ${r.transportista} (${r.dni})`,
            `Descargada en: ${r.asignaciones.map(a => `${a.tolva} (lote ${a.lote}, ${a.kg.toLocaleString('es-ES')} kg)`).join(', ')}`,
            r.analisis ? `Análisis: ${r.analisis.rendimiento != null ? `rendimiento ${r.analisis.rendimiento}%` : 'rendimiento pendiente'} · ${r.analisis.acidez != null ? `acidez ${r.analisis.acidez}º` : 'acidez pendiente'}` : 'Sin análisis de laboratorio'
        ])).join('')
        : vacio('Sin recepciones asociadas.');

    // 3. Molturación
    const procesos = t.procesos.length
        ? t.procesos.map(p => item(`${p.codigo} · ${nombreLinea(p.linea)} · Turno ${p.turno}`, [
            `Inicio: ${formatoFecha(p.fechaInicio) || '—'} · Fin: ${formatoFecha(p.fechaFin) || 'en curso'}`,
            `Tolvas: ${p.vaciados.map(v => `${v.tolva} (Lote ${v.lote}, ${v.kg.toLocaleString('es-ES')} kg)`).join(', ')}`,
            ...p.fases.map(f => {
                if (estadoFase(p, f) === 'omitida') return `${nombreFase(f)}: no se hace`;
                if (!f.fechaInicio) return null;
                const params = FASES_CON_PARAMETROS.includes(f.id) ? ` · ${resumenParametros(f)}` : '';
                return `${nombreFase(f)}: ${textoHorario(f.fechaInicio, f.fechaFin)}${params}`;
            }),
            `Aceite: ${p.lotesAceite.map(l => `${l.codigo} (${l.litros.toLocaleString('es-ES')} L → ${l.deposito})`).join(', ') || '—'}`,
            p.lotesAlperujo.length ? `Alperujo: ${p.lotesAlperujo.map(l => `${l.codigo} (${l.kg.toLocaleString('es-ES')} kg → ${l.deposito})`).join(', ')}` : null
        ])).join('')
        : vacio('Ningún proceso de molturación registrado ha almacenado aceite en este depósito.');

    // 4. Incidencias de esos procesos
    const incidencias = t.incidencias.length
        ? t.incidencias.map(i => item(`${i.id} · ${i.tipo}`, [
            `${formatoFecha(i.fechaHoraIncidencia)} · Zona: ${i.zona} · ${i.origen} · ${i.fechaHoraResolucion ? 'Resuelta' : 'Abierta'}`,
            `Proceso: ${i.proceso}`,
            i.descripcion
        ])).join('')
        : vacio('Sin incidencias registradas en los procesos de este depósito.');

    // 5. Trasvases recibidos
    const trasvases = (dep.trasvasesRecibidos || []).length
        ? dep.trasvasesRecibidos.map(tr => item(`Desde ${tr.desde}${tr.lote ? ` · Lote ${tr.lote}` : ''}`, [`${tr.litros.toLocaleString('es-ES')} L · ${formatoFecha(tr.fecha)}`, tr.comentario ? `Mezcla: ${tr.comentario}` : null])).join('')
        : vacio('No ha recibido aceite de otros depósitos.');

    container.innerHTML = `
        <div class="bg-white border border-neutral-200 rounded-2xl p-5 space-y-1 xl:col-span-2">
            <div class="flex items-center justify-between gap-2">
                <h2 class="text-[15px] font-bold text-black">${dep.nombre} (${dep.codigo})</h2>
                <span class="font-mono text-[10px] font-bold px-2 py-0.5 bg-[#E7E3EA] rounded">${dep.codigoQR}</span>
            </div>
            <p class="text-[12px] text-[#1F1E22]">${dep.zona} · ${dep.tipo} · Acidez ${dep.acidez} · ${dep.ecologico ? 'Ecológico' : 'API'}${dep.esMezcla ? ` · Mezcla: ${dep.comentariosMezcla}` : ''}</p>
            <p class="text-[12px] text-[#1F1E22]">${dep.ocupacion.toLocaleString('es-ES')} / ${dep.capacidad.toLocaleString('es-ES')} L</p>
            <p class="text-[11px] text-[#49454F]">Informe generado el ${formatoFecha(ahora())}</p>
        </div>
        ${seccion('1. Agricultores', agricultores)}
        ${seccion('2. Recepciones de aceituna', recepciones)}
        ${seccion('3. Molturación', procesos)}
        ${seccion('4. Incidencias', incidencias)}
        ${seccion('5. Trasvases recibidos', trasvases)}
        ${t.lotesSinTraza.length ? seccion('Lotes anteriores al sistema', `${vacio('Estos lotes se registraron antes de usar la aplicación y no tienen trazabilidad detallada:')}<ul class="text-[12px] text-[#1F1E22] space-y-0.5">${t.lotesSinTraza.map(l => `<li>• ${l}</li>`).join('')}</ul>`) : ''}
    `;
}

function exportarTrazabilidad() {
    const dep = appState.depositos[appState.trazabilidadDeposito];
    if (!dep) {
        showToast('Elija primero un depósito');
        return;
    }
    // InformeTrazabilidad: quién lo exporta, cuándo y de qué depósito
    appState.informesTrazabilidad.unshift({ fechaExportacion: ahora(), usuario: appState.profile.fullName, deposito: dep.codigo });
    recordOperation(`Informe de trazabilidad de ${dep.codigo} exportado`);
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
function setUserActivo(userName, valor) {
    const user = appState.staffUsers.find(u => u.nombreUsuario === userName);
    if (user) {
        user.activo = valor;
        renderStaffUsers();
    }
}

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
// Alertas del usuario que tiene la sesión iniciada
function misAlertas() {
    return appState.profile ? appState.alertas.filter(a => a.destinatario === appState.profile.userName) : [];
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
    appState.alertas = appState.alertas.filter(a => a.id !== id);
    renderAlertas();
    renderKpis();
    recordOperation('Alerta eliminada');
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

// Incidencia 1 -- 1..* Alerta: se crea una alerta para cada usuario
function crearAlertasIncidencia(inc, gravedad, titulo, detalle, fechaHora) {
    appState.staffUsers.forEach(u => {
        appState.alertas.unshift({
            id: appState.contadorAlerta++,
            incidencia: inc.id,
            destinatario: u.nombreUsuario,
            fechaHora: fechaHora || ahora(),
            gravedad,
            title: titulo,
            detail: detalle
        });
    });
}

function siguienteIdIncidencia() {
    const max = Math.max(100, ...appState.incidencias.map(i => parseInt(i.id.split('-')[1], 10)));
    return `INC-${max + 1}`;
}

// Recurso afectado (como máximo uno) coherente con la zona
function actualizarRecursoIncidencia() {
    const zona = document.getElementById('incZona').value;
    const box = document.getElementById('incRecursoBox');
    const select = document.getElementById('incRecurso');
    const label = document.getElementById('incRecursoLabel');
    let opciones = [];
    if (zona === 'Tolva') {
        label.textContent = 'Tolva afectada';
        opciones = appState.tolvas.map(t => [`tolva:${t.nombre}`, t.nombre]);
    } else if (zona === 'Molturación') {
        label.textContent = 'Línea / proceso afectado';
        opciones = appState.procesos.filter(p => p.fechaInicio && !p.fechaFin)
            .map(p => [`proceso:${p.codigo}`, `${p.codigo} · ${nombreLinea(p.linea)} (en curso)`])
            .concat(appState.lineas.map(l => [`linea:${l.codigo}`, `${l.nombre} (sin proceso concreto)`]));
    } else if (zona === 'Depósito') {
        label.textContent = 'Depósito afectado';
        opciones = appState.depositos.map(d => [`deposito:${d.codigo}`, `${d.codigo} · ${d.zona}`]);
    }
    box.classList.toggle('hidden', opciones.length === 0);
    select.required = opciones.length > 0;
    select.innerHTML = '<option value="" disabled selected>Seleccione…</option>' +
        opciones.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
}

function recursoIncidencia(inc) {
    if (inc.tolva) return inc.tolva;
    if (inc.proceso) return `${inc.proceso} · ${nombreLinea(inc.linea)}`;
    if (inc.linea) return nombreLinea(inc.linea);
    if (inc.deposito) return inc.deposito;
    return '';
}

function renderIncidencias() {
    document.getElementById('incidenciasListContainer').innerHTML = appState.incidencias.map((inc, idx) => {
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
                ${resuelta ? '' : `<button onclick="toggleIncidentResolved(${idx})" class="m3-filled-btn px-3.5 shrink-0">MARCAR RESUELTA</button>`}
            </div>
        `;
    }).join('');
			            document.getElementById('tabCountIncidencias').textContent = appState.incidencias.filter(i => !i.fechaHoraResolucion).length;
}

function submitIncidencia(e) {
    e.preventDefault();
    const tipo = document.getElementById('incTipo').value;
    const zona = document.getElementById('incZona').value;
    const gravedad = document.getElementById('incGravedad').value;
    const desc = document.getElementById('incDesc').value.trim();

    const resuelta = document.getElementById('incResuelta').checked;
    const recurso = document.getElementById('incRecurso').value;
    const fecha = ahora();
    const inc = {
        id: siguienteIdIncidencia(),
        tipo,
        zona,
        origen: 'Manual',
        fechaHoraIncidencia: fecha,
        // RN: la manual se registra ya resuelta, salvo que lleve varios días
        fechaHoraResolucion: resuelta ? fecha : null,
        autor: appState.profile.fullName,
        descripcion: desc
    };
    if (recurso) {
        const [clase, valor] = recurso.split(':');
        inc[clase] = valor;
        if (clase === 'proceso') inc.linea = getProceso(valor).linea;
    }
    appState.incidencias.unshift(inc);
    crearAlertasIncidencia(inc, gravedad, `Incidencia: ${tipo} en ${zona}`, desc);

    renderIncidencias();
    renderAlertas();
    renderKpis();
    e.target.reset();
    actualizarRecursoIncidencia();
    recordOperation(resuelta ? 'Incidencia registrada (resuelta) y alerta emitida' : 'Incidencia registrada y alerta emitida');
}

function toggleIncidentResolved(idx) {
    const inc = appState.incidencias[idx];
    // Una incidencia resuelta no se vuelve a abrir
    if (inc.fechaHoraResolucion) return;
    inc.fechaHoraResolucion = ahora();
    renderIncidencias();
    renderKpis();
    recordOperation(`Incidencia ${inc.id} resuelta`);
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

function handleDesktopLogin(e) {
    e.preventDefault();
    const texto = document.getElementById('loginUser').value.trim().toLowerCase();
    const error = document.getElementById('loginError');
    const user = appState.staffUsers.find(u => u.email.toLowerCase() === texto || u.nombreUsuario.toLowerCase() === texto);
    const contrasenya = document.getElementById('loginPass').value;

    if (!user || user.contrasenya !== contrasenya) {
        error.textContent = 'Usuario o contraseña incorrectos.';
        error.classList.remove('hidden');
        return;
    }
    if (user.rol !== 'gerente') {
        error.textContent = 'El acceso de oficina es solo para el gerente. El resto del personal entra en la tablet con su PIN.';
        error.classList.remove('hidden');
        return;
    }

    cargarPerfil(user);
    setUserActivo(user.nombreUsuario, true);
    renderAlertas();
    renderKpis();
    document.getElementById('loginModal').classList.add('hidden');
    showToast(`Bienvenido, ${user.nombreCompleto}`);
}

function logoutSession() {
    if (appState.profile) setUserActivo(appState.profile.userName, false);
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
    restablecerDatosDemostracion(almacen);
}

iniciarSincronizacion({
    alCambiarFuera() {
        renderTodo();
        showToast('Datos actualizados desde otra pestaña');
    }
}, almacen);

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
}, almacen);

// Un botón del HTML lee appState.selectedDepositIndex
window.appState = appState;
