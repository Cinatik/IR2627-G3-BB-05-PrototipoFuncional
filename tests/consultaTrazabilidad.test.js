import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { simularDisponibilidadERP } from '../src/integracion/pasarelaERP.js';
import * as trazabilidad from '../src/servicios/consultaTrazabilidad.js';
import * as produccion from '../src/servicios/registroProduccion.js';
import { completarHastaDecantacion, prepararDatosDemostracion } from './ayudas.js';

let entorno;
beforeEach(() => {
  entorno = prepararDatosDemostracion();
});
afterEach(() => simularDisponibilidadERP(true));

const textos = (seccion) => seccion.items.flatMap((i) => [i.titulo, ...i.lineas.map((l) => (typeof l === 'string' ? l : l.texto))]);
const seccion = (informe, prefijo) => informe.secciones.find((s) => s.titulo.startsWith(prefijo));

describe('OPSIS-021 validarCodigo', () => {
  it('reconoce depósitos y lotes registrados', () => {
    expect(trazabilidad.validarCodigo('DEP-01')).toBe(true);
    expect(trazabilidad.validarCodigo('la-2026-020')).toBe(true);
    expect(trazabilidad.validarCodigo('LT-090')).toBe(true);
    expect(trazabilidad.validarCodigo('DEP-99')).toBe(false);
  });
});

describe('OPSIS-022 obtenerTrazabilidad', () => {
  it('rechaza un código desconocido con el mensaje de la ERS', () => {
    expect(() => trazabilidad.obtenerTrazabilidad('DEP-99'))
      .toThrow('El código introducido no corresponde a ningún lote o depósito registrado');
  });

  it('reúne agricultores, recepciones, procesos e incidencias de un depósito', () => {
    const traza = trazabilidad.obtenerTrazabilidad('DEP-01');
    expect(traza.procesos.map((p) => p.codigo).sort()).toEqual(['PROC-035', 'PROC-037']);
    expect(traza.recepciones.map((r) => r.numVale).sort()).toEqual(['VAL-2026-060', 'VAL-2026-061', 'VAL-2026-066', 'VAL-2026-067']);
    expect(traza.agricultores.map((a) => a.codigo).sort()).toEqual(['AGR-014', 'AGR-041']);
    expect(traza.avisos).toEqual([]);
  });

  it('si el ERP no responde, muestra los datos propios con un aviso', () => {
    simularDisponibilidadERP(false);
    const traza = trazabilidad.obtenerTrazabilidad('DEP-02');
    expect(traza.avisos).toEqual([trazabilidad.AVISO_ERP_NO_DISPONIBLE]);
    expect(traza.recepciones).toBeNull();
    expect(traza.procesos.length).toBeGreaterThan(0);
    expect(traza.incidencias.map((i) => i.id)).toContain('INC-102');
  });
});

describe('OPSIS-023 generarInforme', () => {
  it('deja constancia del informe y genera el QR solo si se pide', () => {
    const sinQR = trazabilidad.generarInforme('DEP-01', { nombreUsuario: 'aherrera' });
    expect(sinQR.qr).toBeNull();
    const conQR = trazabilidad.generarInforme('DEP-01', { incluirQR: true, nombreUsuario: 'aherrera' });
    expect(conQR.qr).toBe('QR-TRAZ-DEP-01-202612192241');
    expect(entorno.datos().informesTrazabilidad[0]).toMatchObject({ deposito: 'DEP-01', usuario: 'Antonio Herrera', qr: conQR.qr });
  });

  it('guion de demostración: el informe del depósito muestra la temperatura de 28 ºC y la incidencia automática', () => {
    const { incidencia } = produccion.guardarParametros([{ tipo: 'Temperatura', temperaturaMasa: 28 }], 'PROC-042', 'evargas', 'batido');
    entorno.avanzar(10);
    completarHastaDecantacion('PROC-042');
    produccion.registrarLoteAceite('PROC-042', 1500, 'DEP-03', 'evargas');
    produccion.omitirRamaAlperujo('PROC-042', 'evargas');
    produccion.finalizarProceso('PROC-042', 'evargas');

    const { informe } = trazabilidad.generarInforme('DEP-03', { nombreUsuario: 'aherrera' });
    const molturacion = seccion(informe, '3.');
    const proc = molturacion.items.find((i) => i.titulo.startsWith('PROC-042'));
    const alerta = proc.lineas.find((l) => typeof l === 'object' && l.alerta);
    expect(alerta.texto).toContain('Temperatura de la masa: 28 ºC');
    expect(alerta.texto).toContain('Elena Vargas');
    expect(textos(seccion(informe, '4.'))).toEqual(expect.arrayContaining([`${incidencia.id} · Temperatura excedida`]));
    // DEP-03 ya tenía el aceite de PROC-038, con sus recepciones
    expect(textos(seccion(informe, '2.')).join(' ')).toContain('VAL-2026-069');
  });
});
