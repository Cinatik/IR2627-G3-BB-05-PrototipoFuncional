import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { enviarCaracterizacionDeposito, simularDisponibilidadOleoestepa } from '../src/integracion/pasarelaOleoestepa.js';
import * as produccion from '../src/servicios/registroProduccion.js';
import { prepararDatosDemostracion } from './ayudas.js';

// Semilla: VAL-2026-088 es Picual de vuelo ecológica y verde, 5.200 kg sin tolva.
// Tolva 1: Picual API (lote LT-101, desde el 12/11 18:00). Tolva 2: llena.
// Tolva 3: mezcla. Tolva 4: Picual ecológica (LT-104, desde el 12/11 13:00).
// Tolvas 5 y 6 vacías. DEP-04 es ecológico; DEP-01, 02 y 03 son API.
let entorno;
beforeEach(() => {
  entorno = prepararDatosDemostracion();
});
const d = () => entorno.datos();
const tolva = (nombre) => d().tolvas.find((t) => t.nombre === nombre);
const deposito = (codigo) => d().depositos.find((x) => x.codigo === codigo);

const recepcionNueva = (extra = {}) => ({
  agricultor: 'AGR-041 · Cooperativa San Isidro', parcela: 0, transportista: 'Luis Ortega', dni: '30125478m',
  fechaInicio: '2026-12-19T22:00', fechaFin: '', kgAceituna: 20000, variedad: 'picual', calidad: 'vuelo',
  tipoProduccion: 'ecologico', madurez: 'verdePremium', analisis: null, ...extra,
});

describe('recepciones de aceituna (MOCK-004)', () => {
  it('registra una recepción pendiente de tolva y añade la parcela nueva al agricultor', () => {
    const r = produccion.registrarRecepcion(recepcionNueva({ parcela: undefined, parcelaNueva: { poligono: '9', numeroParcela: 77, municipio: 'Herrera' } }), 'cmendoza');
    expect(r).toMatchObject({ numVale: 'VAL-2026-089', dni: '30125478M', fechaInicio: '2026-12-19 22:00', asignaciones: [] });
    expect(d().agricultores.find((a) => a.codigo === 'AGR-041').parcelas.at(-1)).toEqual({ poligono: '9', numeroParcela: 77, municipio: 'Herrera' });
  });

  it('valida fechas y análisis como el prototipo', () => {
    expect(() => produccion.registrarRecepcion(recepcionNueva({ fechaFin: '2026-12-19T21:00' }), 'cmendoza')).toThrow('anterior a la de inicio');
    expect(() => produccion.registrarRecepcion(recepcionNueva({ analisis: { rendimiento: 20, acidez: null } }), 'cmendoza')).toThrow('fecha de envío');
    expect(() => produccion.registrarRecepcion(recepcionNueva({ analisis: { fechaEnvioLaboratorio: '2026-12-19', rendimiento: 20, acidez: null } }), 'cmendoza')).toThrow('juntos');
  });

  it('una recepción ya descargada en tolva no cambia sus kilos ni su tipo de aceituna', () => {
    const r = d().recepciones.find((x) => x.numVale === 'VAL-2026-087');
    const formulario = { ...r, fechaFin: r.fechaFin, parcela: 0, kgAceituna: 7000 };
    expect(() => produccion.actualizarRecepcion('VAL-2026-087', formulario, 'cmendoza')).toThrow('ya está descargada en tolva');
  });

  it('al eliminarla devuelve sus kilos a la tolva', () => {
    produccion.eliminarRecepcion('VAL-2026-087', 'cmendoza'); // 6.100 kg en la Tolva 2 (llena)
    expect(tolva('Tolva 2')).toMatchObject({ kg: 18900, estado: 'Parcialmente llena' });
  });

  it('solo el personal de patio y el gerente registran recepciones (RQNF-015)', () => {
    expect(() => produccion.registrarRecepcion(recepcionNueva(), 'evargas')).toThrow('no permite registrar recepciones');
  });

  it('da de alta agricultores con el código siguiente y sin repetir nombre', () => {
    expect(produccion.crearAgricultor('  Rosa Lara Medina ', 'cmendoza')).toEqual({ codigo: 'AGR-042', nombre: 'Rosa Lara Medina', parcelas: [] });
    expect(() => produccion.crearAgricultor('rosa lara medina', 'cmendoza')).toThrow('ya está registrado');
    expect(() => produccion.crearAgricultor(' ', 'cmendoza')).toThrow('Introduzca el nombre');
    expect(() => produccion.crearAgricultor('Pedro Ruiz', 'evargas')).toThrow(expect.objectContaining({ codigo: 'SIN_PERMISO' }));
  });

  it('numera los vales y anota el final de la descarga una sola vez', () => {
    expect(produccion.siguienteNumeroVale()).toBe('VAL-2026-089');
    expect(produccion.finalizarDescarga('VAL-2026-088', 'cmendoza').fechaFin).toBe('2026-12-19 22:41');
    entorno.avanzar(5);
    expect(produccion.finalizarDescarga('VAL-2026-088', 'cmendoza').fechaFin).toBe('2026-12-19 22:41');
  });
});

describe('CU-006 planificar tolvas (REGN-001)', () => {
  it('OPSIS-004 da las tolvas y solo las recepciones con kilos sin tolva', () => {
    const { tolvas, recepciones } = produccion.obtenerTolvasYRecepcionesSinAsignar();
    expect(tolvas).toHaveLength(6);
    expect(recepciones.map((r) => r.numVale)).toEqual(['VAL-2026-088']);
  });

  it('rechaza una tolva no homogénea: ecológica con API, llena o con mezcla', () => {
    expect(() => produccion.validarAsignacionTolva('VAL-2026-088', 'Tolva 1')).toThrow('no es compatible');
    expect(() => produccion.validarAsignacionTolva('VAL-2026-088', 'Tolva 2')).toThrow('no es compatible');
    expect(() => produccion.validarAsignacionTolva('VAL-2026-088', 'Tolva 3')).toThrow('no es compatible');
  });

  it('asigna a una tolva compatible y actualiza su ocupación', () => {
    const { lote, kg, restantes } = produccion.ejecutarPlanificacionLote('VAL-2026-088', 'Tolva 4', 'cmendoza');
    expect({ lote, kg, restantes }).toEqual({ lote: 'LT-104', kg: 5200, restantes: 0 });
    expect(tolva('Tolva 4').kg).toBe(14100);
  });

  it('si no cabe entera propone dividirla en las tolvas compatibles', () => {
    const r = produccion.registrarRecepcion(recepcionNueva(), 'cmendoza'); // 20.000 kg
    const propuesta = produccion.validarAsignacionTolva(r.numVale, 'Tolva 4'); // caben 16.100
    expect(propuesta).toMatchObject({ kg: 16100, restantes: 3900, tolvasParaElResto: ['Tolva 5', 'Tolva 6'] });

    produccion.ejecutarPlanificacionLote(r.numVale, 'Tolva 4', 'cmendoza');
    const resto = produccion.ejecutarPlanificacionLote(r.numVale, 'Tolva 5', 'cmendoza');
    expect(resto).toMatchObject({ lote: 'LT-105', kg: 3900, restantes: 0 });
    expect(tolva('Tolva 5')).toMatchObject({ estado: 'Parcialmente llena', variedad: 'Picual', ecologico: true });
  });
});

describe('CU-007 vaciado de tolvas (REGN-002 y REGN-007)', () => {
  const vaciar = (nombre, repartos, extra = {}) => produccion.ejecutarVaciadoYCrearProceso(
    nombre, repartos, { fechaInicio: '2026-12-19T22:00', fechaFin: '2026-12-19T22:20', ...extra }, 'cmendoza');

  it('OPSIS-008 da el estado de las líneas: la Línea 1 está moliendo PROC-043', () => {
    const lineas = produccion.obtenerLineasMolturacionLibres()
      .map(({ linea, procesoEnMolienda, procesoPendiente }) => [linea.codigo, procesoEnMolienda?.codigo ?? null, procesoPendiente]);
    expect(lineas).toEqual([['LIN-1', 'PROC-043', null], ['LIN-2', null, null]]);
  });

  it('ordena las tolvas por el tiempo que lleva esperando la aceituna', () => {
    expect(produccion.obtenerTolvasConAceitunaPlanificada().map((x) => x.tolva.nombre)).toEqual(['Tolva 4', 'Tolva 2', 'Tolva 1', 'Tolva 3']);
  });

  it('no vacía una tolva fuera del orden de molienda salvo que se confirme', () => {
    expect(() => vaciar('Tolva 1', [{ linea: 'LIN-2', kg: 5000 }])).toThrow(expect.objectContaining({ codigo: 'ORDEN_MOLIENDA' }));
    expect(() => vaciar('Tolva 1', [{ linea: 'LIN-2', kg: 5000 }])).toThrow('va antes la Tolva 4');
    const { procesos } = vaciar('Tolva 1', [{ linea: 'LIN-2', kg: 5000 }], { saltarOrden: true });
    const proceso = produccion.obtenerProceso(procesos[0]);
    expect(proceso.vaciados[0]).toMatchObject({ tolva: 'Tolva 1', kg: 5000, fueraDeOrden: true });
    expect(tolva('Tolva 1').kg).toBe(13400);
  });

  it('crea un proceso en la línea aunque otro esté moliendo, y los vaciados siguientes se le añaden', () => {
    const primero = vaciar('Tolva 4', [{ linea: 'LIN-1', kg: 4000 }]);
    expect(primero.procesos).toEqual(['PROC-044']);
    const segundo = vaciar('Tolva 4', [{ linea: 'LIN-1', kg: 2000 }]);
    expect(segundo.procesos).toEqual(['PROC-044']);
    expect(produccion.obtenerProceso('PROC-044').vaciados.map((v) => v.kg)).toEqual([4000, 2000]);
  });

  it('reparte entre las dos líneas y no saca más de lo que hay', () => {
    expect(() => vaciar('Tolva 4', [{ linea: 'LIN-1', kg: 5000 }, { linea: 'LIN-2', kg: 5000 }])).toThrow('solo contiene 8900 kg');
    const { procesos, total } = vaciar('Tolva 4', [{ linea: 'LIN-1', kg: 4000 }, { linea: 'LIN-2', kg: 4900 }]);
    expect(procesos).toHaveLength(2);
    expect(total).toBe(8900);
    expect(tolva('Tolva 4')).toMatchObject({ kg: 0, estado: 'Vacía', lote: '-' });
  });
});

describe('CU-004 trasvases (REGN-009, RQF-002)', () => {
  it('OPSIS-011 da los depósitos con su ocupación y su tipo de aceite', () => {
    expect(produccion.obtenerDepositos().map((x) => [x.codigo, x.ocupacion, x.ecologico])).toEqual([
      ['DEP-01', 7000, false], ['DEP-02', 8800, false], ['DEP-03', 4000, false], ['DEP-04', 3850, true],
    ]);
  });

  it('no mezcla aceite ecológico con API', () => {
    expect(() => produccion.validarTrasvase('DEP-01', 'DEP-04', 1000)).toThrow('DEP-01 es API y DEP-04 es ecológico');
  });

  it('exige origen y destino distintos, aceite suficiente y sitio en el destino', () => {
    expect(() => produccion.validarTrasvase('DEP-01', 'DEP-01', 100)).toThrow('diferente al origen');
    expect(() => produccion.validarTrasvase('DEP-01', 'DEP-02', 8000)).toThrow(expect.objectContaining({ codigo: 'SALDO_INSUFICIENTE', detalles: { maximo: 7000 } }));
    deposito('DEP-02').ocupacion = 49500;
    expect(() => produccion.validarTrasvase('DEP-01', 'DEP-02', 1000)).toThrow(expect.objectContaining({ codigo: 'SIN_SITIO', detalles: { libre: 500 } }));
  });

  it('actualiza los dos depósitos y crea el lote en el destino', () => {
    expect(produccion.validarTrasvase('DEP-01', 'DEP-02', 1000)).toEqual({
      origen: { codigo: 'DEP-01', antes: 7000, despues: 6000, capacidad: 50000 },
      destino: { codigo: 'DEP-02', antes: 8800, despues: 9800, capacidad: 50000 },
    });
    const trasvase = produccion.ejecutarTrasvase('DEP-01', 'DEP-02', 1000, 'Mezcla de vuelo con suelo', 'aherrera');
    expect(trasvase).toMatchObject({ loteAceite: 'LA-2026-032', origen: 'DEP-01', destino: 'DEP-02' });
    expect([deposito('DEP-01').ocupacion, deposito('DEP-02').ocupacion]).toEqual([6000, 9800]);
    expect(deposito('DEP-02')).toMatchObject({ esMezcla: true, comentariosMezcla: 'Mezcla de vuelo con suelo' });
    expect(deposito('DEP-02').trasvasesRecibidos[0]).toMatchObject({ desde: 'DEP-01', litros: 1000, lote: 'LA-2026-032' });
  });

  it('un depósito vacío toma el tipo de producción del aceite que recibe', () => {
    deposito('DEP-03').ocupacion = 0;
    produccion.ejecutarTrasvase('DEP-04', 'DEP-03', 500, null, 'aherrera');
    expect(deposito('DEP-03').ecologico).toBe(true);
  });

  it('solo el gerente registra trasvases', () => {
    expect(() => produccion.ejecutarTrasvase('DEP-01', 'DEP-02', 100, null, 'evargas')).toThrow('no permite registrar trasvases');
  });
});

describe('CU-005 expediciones (REGN-005, REGN-006, RQF-002)', () => {
  const transporte = { transportista: 'Rafael Moreno Gil', dni: '28456123l', matricula: '7192-ktr' };

  it('no deja sacar más aceite del que tiene un depósito', () => {
    expect(() => produccion.procesarDatosExpedicion(transporte, [{ deposito: 'DEP-01', cantidad: 8000 }], {}, 'aherrera'))
      .toThrow('DEP-01 solo tiene 7000 L');
    expect(() => produccion.procesarDatosExpedicion(transporte, [{ deposito: 'DEP-01', cantidad: 10 }, { deposito: 'DEP-01', cantidad: 20 }], {}, 'aherrera'))
      .toThrow('está repetido');
  });

  it('pendiente → firmada → enviada; el aceite se descuenta al salir la cisterna', () => {
    const exp = produccion.procesarDatosExpedicion(transporte, [{ deposito: 'DEP-01', cantidad: 2000 }, { deposito: 'DEP-03', cantidad: 1000 }], {}, 'aherrera');
    expect(exp).toMatchObject({ code: 'EXP-2026-04', estado: 'Pendiente', dni: '28456123L', matricula: '7192-KTR' });
    expect(produccion.cantidadTotalExpedicion(exp)).toBe(3000);

    produccion.firmarYGenerarAlbaran(exp.code, 'data:image/png;base64,FIRMA', 'aherrera');
    expect(exp).toMatchObject({ estado: 'Firmada', documento: { numero: 'DOC-2026-04' } });
    expect(deposito('DEP-01').ocupacion).toBe(7000);

    produccion.confirmarSalidaExpedicion(exp.code, 'aherrera');
    expect(exp).toMatchObject({ estado: 'Enviada', fechaEnvio: '2026-12-19 22:41' });
    expect([deposito('DEP-01').ocupacion, deposito('DEP-03').ocupacion]).toEqual([5000, 3000]);
  });

  it('al salir comprueba de nuevo el aceite disponible', () => {
    // EXP-2026-02 está firmada en la semilla: 2.000 L de DEP-02 y 800 L de DEP-04
    deposito('DEP-04').ocupacion = 500;
    expect(() => produccion.confirmarSalidaExpedicion('EXP-2026-02', 'aherrera')).toThrow('DEP-04 ya no tiene 800 L');
  });

  it('no firma sin firma ni envía sin firmar', () => {
    const exp = produccion.procesarDatosExpedicion(transporte, [{ deposito: 'DEP-01', cantidad: 100 }], {}, 'aherrera');
    expect(() => produccion.firmarYGenerarAlbaran(exp.code, '', 'aherrera')).toThrow('Falta la firma');
    expect(() => produccion.confirmarSalidaExpedicion(exp.code, 'aherrera')).toThrow('tiene que estar firmada');
  });
});

describe('corrección de recepciones ya descargadas', () => {
  it('en la aceituna de suelo conserva el tipo de producción y deja corregir el resto', () => {
    // VAL-2026-069: suelo, descargada en la Tolva 5, con tipo de producción en los datos de ejemplo
    const r = d().recepciones.find((x) => x.numVale === 'VAL-2026-069');
    const formulario = { ...r, parcela: 0, tipoProduccion: null, transportista: 'Luis Ortega Ruiz' };
    produccion.actualizarRecepcion('VAL-2026-069', formulario, 'cmendoza');
    expect(r).toMatchObject({ transportista: 'Luis Ortega Ruiz', tipoProduccion: 'aceitunaProduccionIntegrada' });
  });
});

describe('Intranet de Oleoestepa (RQF-013 y RQF-014, simulada)', () => {
  afterEach(() => simularDisponibilidadOleoestepa(true));

  it('consulta la caracterización de un depósito por su código QR', () => {
    expect(produccion.consultarCaracterizacionDeposito('DEP-04')).toEqual({
      qr: 'QR-OLEO-DEP04-2026', deposito: 'DEP-04', tipo: 'Virgen Extra', acidez: '0,14º', ecologico: true, certificado: 'AOVE',
    });
    expect(enviarCaracterizacionDeposito(deposito('DEP-01'))).toEqual({ deposito: 'DEP-01', qr: 'QR-OLEO-DEP01-2026', recibido: true });
  });

  it('si la Intranet no responde, avisa con un error de integración', () => {
    simularDisponibilidadOleoestepa(false);
    expect(() => produccion.consultarCaracterizacionDeposito('DEP-01'))
      .toThrow(expect.objectContaining({ name: 'ErrorIntegracion', message: 'La Intranet de Oleoestepa no responde' }));
  });
});
