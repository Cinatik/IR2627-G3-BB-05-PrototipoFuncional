/**
 * Guion de demostración de CLAUDE.md (criterio de aceptación), recorrido con
 * los servicios en el mismo orden que en el navegador. `navegador` hace de
 * localStorage: la página de gerencia y las recargas son almacenes nuevos que
 * leen los mismos datos guardados. Cada paso parte de lo que dejó el anterior.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { crearAlmacenDatos, establecerAlmacen } from '../src/datos/persistencia.js';
import * as trazabilidad from '../src/servicios/consultaTrazabilidad.js';
import * as incidencias from '../src/servicios/gestionIncidencias.js';
import * as sinConexion from '../src/servicios/modoSinConexion.js';
import * as produccion from '../src/servicios/registroProduccion.js';
import * as usuarios from '../src/servicios/usuarios.js';
import { completarHastaDecantacion, prepararDatosDemostracion } from './ayudas.js';

let entorno;
let automatica;
let manual;

beforeAll(() => {
  entorno = prepararDatosDemostracion(); // 19/12/2026 22:41
  sinConexion.iniciarModoSinConexion({ dispositivo: 'planta', almacen: entorno.navegador });
});

/** Otra pestaña, o la misma recargada: lee lo que hay guardado en el navegador. */
const abrirPestanya = () => crearAlmacenDatos({ almacen: entorno.navegador, ventana: null }).datos;
const destinatarios = (datos, incidencia) => datos.alertas
  .filter((a) => a.incidencia === incidencia.id).map((a) => a.destinatario).sort();
const proceso = (datos, codigo) => datos.procesos.find((p) => p.codigo === codigo);
const fase = (datos, codigo, faseId) => produccion.getFase(proceso(datos, codigo), faseId);
const lineasDelInforme = (informe) => informe.secciones
  .flatMap((s) => s.items.flatMap((i) => [i.titulo, ...i.lineas]))
  .map((l) => (typeof l === 'string' ? { texto: l, alerta: false } : l));

describe('guion de demostración', () => {
  it('1. con el PIN 2211, 28 ºC en el batido de la Línea 1 se resalta y crea una incidencia automática crítica con alertas', () => {
    expect(usuarios.identificarPorPin('2211').nombreCompleto).toBe('Elena Vargas');
    const batiendo = entorno.datos().procesos
      .filter((p) => p.linea === 'LIN-1' && produccion.estadoFase(p, produccion.getFase(p, 'batido')) === 'enCurso');
    expect(batiendo.map((p) => p.codigo)).toEqual(['PROC-042']);

    const lectura = [{ tipo: 'Temperatura', temperaturaMasa: 28 }];
    expect(produccion.prevalidarParametros(lectura)).toBe(true); // se resalta en rojo
    ({ incidencia: automatica } = produccion.guardarParametros(lectura, 'PROC-042', 'evargas', 'batido'));

    expect(automatica).toMatchObject({
      origen: 'Automática', tipo: 'Temperatura excedida', linea: 'LIN-1', proceso: 'PROC-042', fechaHoraResolucion: null,
    });
    const alertas = entorno.datos().alertas.filter((a) => a.incidencia === automatica.id);
    expect(alertas.map((a) => a.gravedad)).toEqual(['critica', 'critica', 'critica', 'critica']);
    // Los activos (Carlos, Elena y Noelia) y siempre el gerente, aunque no esté activo (REGN-011)
    expect(destinatarios(entorno.datos(), automatica)).toEqual(['aherrera', 'cmendoza', 'evargas', 'noelia']);
  });

  it('2. con el PIN 1111, una segunda incidencia abierta en la misma tolva se avisa y no se registra (REGN-010)', () => {
    expect(usuarios.identificarPorPin('1111', 'evargas').nombreCompleto).toBe('Carlos Mendoza');
    const enTolva5 = (tipo) => ({
      tipo, zona: 'Tolva', recurso: 'tolva:Tolva 5', gravedad: 'media', descripcion: `${tipo} en la tolva 5`, resuelta: false,
    });
    ({ incidencia: manual } = incidencias.registrarIncidencia(enTolva5('Rotura'), null, 'cmendoza'));
    expect(manual).toMatchObject({ origen: 'Manual', tolva: 'Tolva 5', autor: 'Carlos Mendoza', fechaHoraResolucion: null });

    const { incidenciasAbiertas } = incidencias.prepararResumenIncidencia(enTolva5('Derrame'), 'cmendoza');
    expect(incidenciasAbiertas.map((i) => i.id)).toEqual([manual.id]);
    expect(() => incidencias.registrarIncidencia(enTolva5('Derrame'), null, 'cmendoza'))
      .toThrow(expect.objectContaining({ codigo: 'RECURSO_CON_INCIDENCIA_ABIERTA' }));
    expect(entorno.datos().incidencias.filter((i) => i.tolva === 'Tolva 5')).toHaveLength(1);
  });

  it('3. la página de gerencia, abierta en otra pestaña, ve las incidencias y las alertas nuevas', () => {
    const gerencia = abrirPestanya();
    expect(gerencia.incidencias.slice(0, 2).map((i) => i.id)).toEqual([manual.id, automatica.id]);
    const delGerente = gerencia.alertas.filter((a) => a.destinatario === 'aherrera').map((a) => a.incidencia);
    expect(delGerente).toEqual(expect.arrayContaining([automatica.id, manual.id]));
  });

  it('4. al completar el proceso y almacenar su aceite, el informe del depósito muestra los 28 ºC y la incidencia automática', () => {
    usuarios.identificarPorPin('2211', 'cmendoza');
    entorno.avanzar(10);
    completarHastaDecantacion('PROC-042'); // con una nueva lectura de 26 ºC en el batido
    produccion.registrarLoteAceite('PROC-042', 1500, 'DEP-03', 'evargas');
    produccion.iniciarFase('PROC-042', 'batidoAlperujo', 'evargas');
    produccion.finalizarFase('PROC-042', 'batidoAlperujo', 'evargas');
    produccion.iniciarFase('PROC-042', 'centHorAlperujo', 'evargas');
    produccion.guardarParametros([{ tipo: 'Centrifugado', velocidad: 3000 }], 'PROC-042', 'evargas', 'centHorAlperujo');
    produccion.finalizarFase('PROC-042', 'centHorAlperujo', 'evargas');
    produccion.registrarLoteAlperujo('PROC-042', 9000, 'DAL-01', 'evargas');
    produccion.finalizarProceso('PROC-042', 'evargas');
    expect(produccion.estadoProceso(produccion.obtenerProceso('PROC-042'))).toBe('Finalizado');

    const { informe } = trazabilidad.generarInforme('DEP-03', { nombreUsuario: 'aherrera' });
    const lineas = lineasDelInforme(informe);
    expect(lineas.find((l) => l.texto.includes('Temperatura de la masa: 28 ºC'))).toMatchObject({ alerta: true });
    expect(lineas.find((l) => l.texto.includes('Temperatura de la masa: 26 ºC'))).toMatchObject({ alerta: false });
    expect(lineas.map((l) => l.texto)).toContain(`${automatica.id} · Temperatura excedida`);
  });

  it('5. sin conexión, el parámetro queda pendiente; al reconectar se aplica y el contador vuelve a cero', () => {
    // La operaria pasa al batido el otro proceso de la Línea 1
    produccion.finalizarFase('PROC-043', 'molienda', 'evargas');
    produccion.iniciarFase('PROC-043', 'batido', 'evargas');

    sinConexion.desconectar();
    const lectura = [[{ tipo: 'Temperatura', temperaturaMasa: 25 }], 'PROC-043', 'evargas', 'batido'];
    expect(sinConexion.ejecutar('registroProduccion.guardarParametros', lectura).aplicada).toBe(false);
    expect(sinConexion.pendientes()).toHaveLength(1);
    expect(fase(abrirPestanya(), 'PROC-043', 'batido').parametros).toEqual([]);

    const { aplicadas, fallidas } = sinConexion.reconectar();
    expect([aplicadas.length, fallidas.length]).toEqual([1, 0]);
    expect(sinConexion.pendientes()).toEqual([]);
    expect(fase(abrirPestanya(), 'PROC-043', 'batido').parametros.at(-1).temperaturaMasa).toBe(25);
  });

  it('6. al recargar, todos los datos siguen ahí y no queda nada pendiente', () => {
    const recargada = abrirPestanya();
    expect(recargada.incidencias.map((i) => i.id)).toEqual(expect.arrayContaining([automatica.id, manual.id]));
    const temperaturas = fase(recargada, 'PROC-042', 'batido').parametros.filter((p) => p.tipo === 'Temperatura');
    expect(temperaturas.map((p) => [p.temperaturaMasa, p.usuario])).toEqual([[28, 'Elena Vargas'], [26, 'Elena Vargas']]);
    expect(proceso(recargada, 'PROC-042').fechaFin).not.toBeNull();
    expect(recargada.depositos.find((d) => d.codigo === 'DEP-03').ocupacion).toBe(5500);
    expect(fase(recargada, 'PROC-043', 'batido').parametros.at(-1).temperaturaMasa).toBe(25);
    expect(recargada.informesTrazabilidad[0]).toMatchObject({ deposito: 'DEP-03' });

    establecerAlmacen(crearAlmacenDatos({ almacen: entorno.navegador, ventana: null }));
    sinConexion.iniciarModoSinConexion({ dispositivo: 'planta', almacen: entorno.navegador });
    expect(sinConexion.pendientes()).toEqual([]);
    expect(sinConexion.estaSinConexion()).toBe(false);
  });
});
