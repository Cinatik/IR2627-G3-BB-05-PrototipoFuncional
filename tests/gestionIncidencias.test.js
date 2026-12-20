import { beforeEach, describe, expect, it } from 'vitest';
import * as incidencias from '../src/servicios/gestionIncidencias.js';
import { identificarPorPin } from '../src/servicios/usuarios.js';
import { prepararDatosDemostracion } from './ayudas.js';

// Usuarios de la semilla: activos Carlos (operario de patio), Elena (operaria
// de molino) y Noelia (jefa de molino); inactivos Francisco (jefe de patio) y
// Antonio (gerente).
let entorno;
beforeEach(() => {
  entorno = prepararDatosDemostracion();
});

const enTolva = (tolva, extra = {}) => ({
  tipo: 'Rotura', zona: 'Tolva', recurso: `tolva:${tolva}`, gravedad: 'media',
  descripcion: 'Rotura de la rejilla', resuelta: false, ...extra,
});
const destinatarios = (incidencia) => entorno.datos().alertas
  .filter((a) => a.incidencia === incidencia.id).map((a) => a.destinatario).sort();

describe('OPSIS-017 obtenerDatosFormularioIncidencia', () => {
  it('da los recursos de cada zona', () => {
    const formulario = incidencias.obtenerDatosFormularioIncidencia();
    expect(formulario.recursosPorZona.Tolva).toHaveLength(6);
    expect(formulario.recursosPorZona['Molturación'].map((r) => r.valor)).toEqual(
      expect.arrayContaining(['proceso:PROC-042', 'proceso:PROC-043', 'linea:LIN-1', 'linea:LIN-2']),
    );
    expect(formulario.recursosPorZona['Recepción']).toEqual([]);
  });
});

describe('OPSIS-019 registrarIncidencia', () => {
  it('registra una incidencia manual con su autor y la fecha y hora actuales', () => {
    const { incidencia } = incidencias.registrarIncidencia(enTolva('Tolva 1'), null, 'cmendoza');
    expect(incidencia).toMatchObject({
      id: 'INC-106', origen: 'Manual', tolva: 'Tolva 1', autor: 'Carlos Mendoza',
      fechaHoraIncidencia: '2026-12-19 22:41', fechaHoraResolucion: null,
    });
    expect(entorno.datos().incidencias[0]).toBe(incidencia);
  });

  it('una manual puede registrarse ya resuelta, con fecha de resolución (REGN-010)', () => {
    const { incidencia } = incidencias.registrarIncidencia(enTolva('Tolva 1', { resuelta: true }), null, 'cmendoza');
    expect(incidencia.fechaHoraResolucion).toBe('2026-12-19 22:41');
  });

  it('pide los campos obligatorios y un recurso coherente con la zona', () => {
    expect(() => incidencias.registrarIncidencia(enTolva('Tolva 1', { descripcion: ' ' }), null, 'cmendoza'))
      .toThrow(expect.objectContaining({ codigo: 'CAMPOS_OBLIGATORIOS', detalles: { campos: ['descripcion'] } }));
    expect(() => incidencias.registrarIncidencia(enTolva('Tolva 1', { recurso: 'deposito:DEP-01' }), null, 'cmendoza'))
      .toThrow('no corresponde a la zona Tolva');
  });
});

describe('REGN-010: una sola incidencia abierta por recurso', () => {
  it('avisa si la tolva ya tiene una incidencia abierta y no registra otra', () => {
    const { incidencia: primera } = incidencias.registrarIncidencia(enTolva('Tolva 1'), null, 'cmendoza');

    const { incidenciasAbiertas } = incidencias.prepararResumenIncidencia(enTolva('Tolva 1', { tipo: 'Derrame' }), 'cmendoza');
    expect(incidenciasAbiertas.map((i) => i.id)).toEqual([primera.id]);
    expect(() => incidencias.registrarIncidencia(enTolva('Tolva 1', { tipo: 'Derrame' }), null, 'cmendoza'))
      .toThrow(expect.objectContaining({ codigo: 'RECURSO_CON_INCIDENCIA_ABIERTA' }));
    expect(entorno.datos().incidencias.filter((i) => i.tolva === 'Tolva 1')).toHaveLength(1);
  });

  it('permite actualizar la incidencia abierta', () => {
    const { incidencia } = incidencias.registrarIncidencia(enTolva('Tolva 1'), null, 'cmendoza');
    entorno.avanzar(5);
    incidencias.actualizarIncidencia(incidencia.id, enTolva('Tolva 1', { descripcion: 'Ya ha llegado el repuesto' }), 'cmendoza');
    expect(incidencia.descripcion).toContain('Actualización 19/12/2026 22:46 (Carlos Mendoza): Ya ha llegado el repuesto');
    expect(incidencia.fechaHoraResolucion).toBeNull();
  });

  it('o cerrarla antes de registrar la nueva', () => {
    const { incidencia: primera } = incidencias.registrarIncidencia(enTolva('Tolva 1'), null, 'cmendoza');
    const { incidencia: segunda, cerradas } = incidencias.registrarIncidencia(enTolva('Tolva 1', { tipo: 'Derrame' }), null, 'cmendoza', { cerrarAbiertas: true });
    expect(cerradas).toEqual([primera.id]);
    expect(primera.fechaHoraResolucion).not.toBeNull();
    expect(segunda.fechaHoraResolucion).toBeNull();
  });

  it('cerrarla anota la hora de resolución una sola vez y deja registrar otra en el recurso', () => {
    const { incidencia } = incidencias.registrarIncidencia(enTolva('Tolva 1'), null, 'cmendoza');
    entorno.avanzar(15);
    expect(incidencias.cerrarIncidencia(incidencia.id, 'cmendoza').fechaHoraResolucion).toBe('2026-12-19 22:56');
    entorno.avanzar(5);
    expect(incidencias.cerrarIncidencia(incidencia.id, 'cmendoza').fechaHoraResolucion).toBe('2026-12-19 22:56');
    expect(() => incidencias.registrarIncidencia(enTolva('Tolva 1', { tipo: 'Derrame' }), null, 'cmendoza')).not.toThrow();
    expect(() => incidencias.cerrarIncidencia('INC-999', 'cmendoza')).toThrow('No existe la incidencia INC-999');
  });

  it('en molturación el recurso es la línea, aunque se indique el proceso', () => {
    incidencias.registrarIncidencia({ ...enTolva(''), zona: 'Molturación', recurso: 'linea:LIN-1' }, null, 'noelia');
    const { incidenciasAbiertas } = incidencias.prepararResumenIncidencia({ ...enTolva(''), zona: 'Molturación', recurso: 'proceso:PROC-042' }, 'noelia');
    expect(incidenciasAbiertas).toHaveLength(1);
  });

  it('una incidencia automática se registra siempre abierta', () => {
    const incidencia = incidencias.generarIncidenciaAutomatica('LIN-2', 'LT-104', 'Temperatura masa 29 ºC (> 27 ºC)');
    expect(incidencia).toMatchObject({ origen: 'Automática', fechaHoraResolucion: null, autor: null });
  });
});

describe('REGN-011: alertas para los usuarios activos y siempre para el gerente', () => {
  it('no avisa a los usuarios inactivos, salvo al gerente', () => {
    const { incidencia, alertas } = incidencias.registrarIncidencia(enTolva('Tolva 1'), null, 'cmendoza');
    expect(destinatarios(incidencia)).toEqual(['aherrera', 'cmendoza', 'evargas', 'noelia']);
    expect(alertas.every((a) => a.gravedad === 'media')).toBe(true);
  });

  it('las automáticas avisan con gravedad crítica', () => {
    const incidencia = incidencias.generarIncidenciaAutomatica('LIN-1', 'LT-101', 'Temperatura masa 28 ºC (> 27 ºC)', { proceso: 'PROC-042' });
    expect(destinatarios(incidencia)).toEqual(['aherrera', 'cmendoza', 'evargas', 'noelia']);
    expect(entorno.datos().alertas.filter((a) => a.incidencia === incidencia.id).every((a) => a.gravedad === 'critica')).toBe(true);
  });

  it('quien se identifica con su PIN pasa a recibir alertas', () => {
    identificarPorPin('1122', 'cmendoza'); // Francisco entra en la tablet en lugar de Carlos
    const { incidencia } = incidencias.registrarIncidencia(enTolva('Tolva 1'), null, 'fgomez');
    expect(destinatarios(incidencia)).toEqual(['aherrera', 'evargas', 'fgomez', 'noelia']);
  });

  it('cada usuario solo elimina sus propias alertas', () => {
    const { alertas } = incidencias.registrarIncidencia(enTolva('Tolva 1'), null, 'cmendoza');
    const deCarlos = alertas.find((a) => a.destinatario === 'cmendoza');
    expect(incidencias.eliminarAlerta(deCarlos.id, 'aherrera')).toBe(false);
    expect(incidencias.eliminarAlerta(deCarlos.id, 'cmendoza')).toBe(true);
    expect(incidencias.alertasDeUsuario('cmendoza').some((a) => a.id === deCarlos.id)).toBe(false);
  });
});
