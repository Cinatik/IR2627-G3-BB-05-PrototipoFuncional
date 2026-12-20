import { beforeEach, describe, expect, it } from 'vitest';
import * as produccion from '../src/servicios/registroProduccion.js';
import { completarHastaDecantacion, prepararDatosDemostracion } from './ayudas.js';

// En la semilla, PROC-042 (Línea 1) está batiendo con el lote de tolva LT-101
// y PROC-043 (también Línea 1) está moliendo. Elena Vargas es operaria de molino.
let entorno;
beforeEach(() => {
  entorno = prepararDatosDemostracion();
});

const temperatura = (valor) => [{ tipo: 'Temperatura', temperaturaMasa: valor }];
const fase = (codigo, id) => produccion.getFase(produccion.obtenerProceso(codigo), id);

describe('OPSIS-001 validarLoteActivo', () => {
  it('encuentra el proceso activo de un lote de tolva y su fase en curso', () => {
    const { proceso, fasesEnCurso } = produccion.validarLoteActivo('LT-101');
    expect(proceso.codigo).toBe('PROC-042');
    expect(fasesEnCurso.map((f) => f.id)).toEqual(['batido']);
  });

  it('rechaza un lote inexistente o de un proceso ya finalizado', () => {
    expect(() => produccion.validarLoteActivo('LT-999')).toThrow('El lote no es válido o no tiene un proceso activo');
    expect(() => produccion.validarLoteActivo('PROC-041')).toThrow('El lote no es válido o no tiene un proceso activo');
  });
});

describe('OPSIS-002 prevalidarParametros (REGN-004)', () => {
  it('marca la temperatura de la masa por encima de 27 ºC', () => {
    expect(produccion.prevalidarParametros(temperatura(28))).toBe(true);
    expect(produccion.prevalidarParametros(temperatura(27.1))).toBe(true);
    expect(produccion.prevalidarParametros(temperatura(27))).toBe(false);
    expect(produccion.prevalidarParametros([{ tipo: 'Talco', anyadeDosis: true, cantidad: 30 }])).toBe(false);
  });

  it('no guarda nada', () => {
    const antes = JSON.stringify(entorno.datos());
    produccion.prevalidarParametros(temperatura(30));
    expect(JSON.stringify(entorno.datos())).toBe(antes);
  });
});

describe('OPSIS-003 guardarParametros', () => {
  it('guarda la medición con fecha, hora y usuario', () => {
    const { guardados, incidencia } = produccion.guardarParametros(temperatura(25.9), 'PROC-042', 'evargas', 'batido');
    expect(incidencia).toBeNull();
    expect(guardados).toEqual([
      expect.objectContaining({ tipo: 'Temperatura', temperaturaMasa: 25.9, requiereModificacion: false, fechaHora: '2026-12-19 22:41', usuario: 'Elena Vargas' }),
    ]);
    expect(produccion.ultimoParametro(fase('PROC-042', 'batido'), 'Temperatura').temperaturaMasa).toBe(25.9);
  });

  it('con más de 27 ºC genera una incidencia automática crítica, abierta y sin autor (REGN-004, REGN-010)', () => {
    const { incidencia } = produccion.guardarParametros(temperatura(28), 'PROC-042', 'evargas', 'batido');
    expect(incidencia).toMatchObject({
      origen: 'Automática', tipo: 'Temperatura excedida', zona: 'Molturación',
      linea: 'LIN-1', proceso: 'PROC-042', lote: 'LT-101', fechaHoraResolucion: null, autor: null,
    });
    const alertas = entorno.datos().alertas.filter((a) => a.incidencia === incidencia.id);
    expect(alertas.length).toBeGreaterThan(0);
    expect(alertas.every((a) => a.gravedad === 'critica')).toBe(true);
  });

  it('no duplica la incidencia si la temperatura sigue alta en el mismo proceso', () => {
    const primera = produccion.guardarParametros(temperatura(28), 'PROC-042', 'evargas', 'batido').incidencia;
    entorno.avanzar(5);
    const segunda = produccion.guardarParametros(temperatura(28.5), 'PROC-042', 'evargas', 'batido').incidencia;
    expect(segunda.id).toBe(primera.id);
    expect(segunda.descripcion).toContain('28.5');
    const abiertas = entorno.datos().incidencias.filter((i) => i.proceso === 'PROC-042' && !i.fechaHoraResolucion);
    expect(abiertas).toHaveLength(1);
  });

  it('una corrección se añade al histórico: la lectura de 28 ºC no se pierde', () => {
    produccion.guardarParametros(temperatura(28), 'PROC-042', 'evargas', 'batido');
    entorno.avanzar(10);
    produccion.guardarParametros(temperatura(26.2), 'PROC-042', 'evargas', 'batido');
    const lecturas = fase('PROC-042', 'batido').parametros.filter((p) => p.tipo === 'Temperatura').map((p) => p.temperaturaMasa);
    expect(lecturas).toEqual([28, 26.2]);
    expect(produccion.ultimoParametro(fase('PROC-042', 'batido'), 'Temperatura').requiereModificacion).toBe(false);
  });

  it('no repite una medición idéntica a la anterior', () => {
    produccion.guardarParametros(temperatura(26), 'PROC-042', 'evargas', 'batido');
    const { guardados } = produccion.guardarParametros(temperatura(26), 'PROC-042', 'evargas', 'batido');
    expect(guardados).toEqual([]);
  });

  it('solo el personal de molino y el gerente registran parámetros (RQNF-015)', () => {
    expect(() => produccion.guardarParametros(temperatura(25), 'PROC-042', 'cmendoza', 'batido')).toThrow('no permite registrar parámetros');
    expect(() => produccion.guardarParametros(temperatura(25), 'PROC-042', 'aherrera', 'batido')).not.toThrow();
  });

  it('valida la fase y los valores', () => {
    expect(() => produccion.guardarParametros([{ tipo: 'Centrifugado', velocidad: 3000 }], 'PROC-042', 'evargas', 'centVertical')).toThrow('no está en curso');
    expect(() => produccion.guardarParametros([{ tipo: 'Agua', cantidad: 10, temperatura: 20 }], 'PROC-042', 'evargas', 'batido')).toThrow('no se registra');
    expect(() => produccion.guardarParametros([{ tipo: 'Talco', anyadeDosis: true }], 'PROC-042', 'evargas', 'batido')).toThrow('kg de talco');
    expect(() => produccion.guardarParametros([], 'PROC-042', 'evargas', 'batido')).toThrow('al menos un dato');
  });
});

describe('seguimiento del proceso', () => {
  it('no deja terminar el batido con la temperatura por encima del límite', () => {
    produccion.guardarParametros(temperatura(28), 'PROC-042', 'evargas', 'batido');
    expect(() => produccion.finalizarFase('PROC-042', 'batido', 'evargas')).toThrow('supera 27 ºC');
    produccion.guardarParametros(temperatura(26), 'PROC-042', 'evargas', 'batido');
    expect(() => produccion.finalizarFase('PROC-042', 'batido', 'evargas')).not.toThrow();
  });

  it('REGN-007 por fase: la molienda de la Línea 1 está ocupada por PROC-043', () => {
    const p = produccion.obtenerProceso('PROC-042');
    expect(produccion.estadoFase(p, produccion.getFase(p, 'batido'))).toBe('enCurso');
    const otro = produccion.obtenerProceso('PROC-043');
    expect(produccion.estadoFase(otro, produccion.getFase(otro, 'molienda'))).toBe('enCurso');
  });

  it('el aceite solo se almacena tras la decantación y suma a la ocupación del depósito (REGN-008, RQF-002)', () => {
    expect(() => produccion.registrarLoteAceite('PROC-042', 1000, 'DEP-03', 'evargas')).toThrow('cuando termine la decantación');
  });

  it('no mezcla aceite ecológico con API en un depósito', () => {
    // PROC-042 sale de la Tolva 1 (API); DEP-04 es ecológico y tiene aceite
    completarHastaDecantacion('PROC-042');
    expect(() => produccion.registrarLoteAceite('PROC-042', 1000, 'DEP-04', 'evargas')).toThrow('no se pueden mezclar');
    const antes = entorno.datos().depositos.find((d) => d.codigo === 'DEP-03').ocupacion;
    const lote = produccion.registrarLoteAceite('PROC-042', 1000, 'DEP-03', 'evargas');
    expect(lote.codigo).toBe('LA-2026-032');
    expect(entorno.datos().depositos.find((d) => d.codigo === 'DEP-03').ocupacion).toBe(antes + 1000);
  });

  it('el alperujo solo se almacena tras su centrifugado y suma al depósito de alperujo (REGN-008)', () => {
    completarHastaDecantacion('PROC-042');
    expect(() => produccion.registrarLoteAlperujo('PROC-042', 9000, 'DAL-01', 'evargas')).toThrow('cuando termine su centrifugado');
    produccion.iniciarFase('PROC-042', 'batidoAlperujo', 'evargas');
    produccion.finalizarFase('PROC-042', 'batidoAlperujo', 'evargas');
    produccion.iniciarFase('PROC-042', 'centHorAlperujo', 'evargas');
    produccion.guardarParametros([{ tipo: 'Centrifugado', velocidad: 3000 }], 'PROC-042', 'evargas', 'centHorAlperujo');
    produccion.finalizarFase('PROC-042', 'centHorAlperujo', 'evargas');

    expect(() => produccion.registrarLoteAlperujo('PROC-042', 50000, 'DAL-01', 'evargas')).toThrow('no tiene sitio');
    expect(produccion.registrarLoteAlperujo('PROC-042', 9000, 'DAL-01', 'evargas'))
      .toMatchObject({ codigo: 'ALP-2026-019', kg: 9000, deposito: 'DAL-01' });
    expect(entorno.datos().depositosAlperujo.find((d) => d.codigo === 'DAL-01').ocupacion).toBe(41000);
  });

  it('el proceso solo se cierra con su aceite almacenado y el alperujo terminado o descartado', () => {
    const proc = () => produccion.obtenerProceso('PROC-042');
    expect(() => produccion.finalizarProceso('PROC-042', 'evargas')).toThrow('terminar la decantación');
    completarHastaDecantacion('PROC-042');
    expect(() => produccion.finalizarProceso('PROC-042', 'evargas')).toThrow('Antes guarde el aceite');
    produccion.registrarLoteAceite('PROC-042', 1500, 'DEP-03', 'evargas');
    expect(produccion.procesoListoParaCerrar(proc())).toBe(false);
    expect(() => produccion.finalizarProceso('PROC-042', 'evargas')).toThrow('Termine el alperujo');

    produccion.omitirRamaAlperujo('PROC-042', 'evargas');
    expect(produccion.procesoListoParaCerrar(proc())).toBe(true);
    expect(produccion.finalizarProceso('PROC-042', 'evargas').fechaFin).toBe('2026-12-19 22:41');
    expect(produccion.estadoProceso(proc())).toBe('Finalizado');
  });
});
