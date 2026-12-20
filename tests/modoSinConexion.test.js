import { beforeEach, describe, expect, it } from 'vitest';
import { claveCola } from '../src/datos/colaSinConexion.js';
import { obtenerAlmacen } from '../src/datos/persistencia.js';
import * as sinConexion from '../src/servicios/modoSinConexion.js';
import * as produccion from '../src/servicios/registroProduccion.js';
import { almacenEnMemoria, prepararDatosDemostracion } from './ayudas.js';

let entorno;
let almacenCola;
beforeEach(() => {
  entorno = prepararDatosDemostracion(); // 19/12/2026 22:41
  almacenCola = almacenEnMemoria();
  sinConexion.iniciarModoSinConexion({ dispositivo: 'planta', almacen: almacenCola });
});

const temperatura = (valor) => [[{ tipo: 'Temperatura', temperaturaMasa: valor }], 'PROC-042', 'evargas', 'batido'];
const batidoCompartido = () => entorno.almacen.datos.procesos.find((p) => p.codigo === 'PROC-042').fases.find((f) => f.id === 'batido');
const batidoVisible = () => produccion.getFase(produccion.obtenerProceso('PROC-042'), 'batido');

describe('con conexión', () => {
  it('aplica la operación en el momento', () => {
    const { aplicada } = sinConexion.ejecutar('registroProduccion.guardarParametros', temperatura(25));
    expect(aplicada).toBe(true);
    expect(batidoCompartido().parametros.at(-1).temperaturaMasa).toBe(25);
    expect(sinConexion.pendientes()).toEqual([]);
  });
});

describe('sin conexión (RQNF-001)', () => {
  it('deja la operación pendiente: se ve en la tablet pero no en los datos compartidos', () => {
    sinConexion.desconectar();
    const { aplicada, resultado } = sinConexion.ejecutar('registroProduccion.guardarParametros', temperatura(28));

    expect(aplicada).toBe(false);
    expect(resultado.incidencia.tipo).toBe('Temperatura excedida');
    expect(sinConexion.pendientes()).toHaveLength(1);
    expect(batidoVisible().parametros.at(-1).temperaturaMasa).toBe(28);
    expect(batidoCompartido().parametros.some((p) => p.tipo === 'Temperatura')).toBe(false);
    expect(entorno.almacen.datos.incidencias).toHaveLength(5);
  });

  it('al reconectar aplica la cola con la hora en que se hizo y la deja vacía', () => {
    sinConexion.desconectar();
    sinConexion.ejecutar('registroProduccion.guardarParametros', temperatura(28));
    entorno.avanzar(30);

    const { aplicadas, fallidas } = sinConexion.reconectar();

    expect(aplicadas).toHaveLength(1);
    expect(fallidas).toEqual([]);
    expect(sinConexion.pendientes()).toEqual([]);
    expect(sinConexion.estaSinConexion()).toBe(false);
    expect(batidoCompartido().parametros.at(-1)).toMatchObject({ temperaturaMasa: 28, fechaHora: '2026-12-19 22:41' });
    expect(entorno.almacen.datos.incidencias[0]).toMatchObject({ origen: 'Automática', fechaHoraIncidencia: '2026-12-19 22:41' });
    expect(obtenerAlmacen()).toBe(entorno.almacen);
  });

  it('permite encadenar operaciones: empezar una fase y anotar sus parámetros', () => {
    sinConexion.ejecutar('registroProduccion.guardarParametros', temperatura(26));
    sinConexion.ejecutar('registroProduccion.finalizarFase', ['PROC-042', 'batido', 'evargas']);
    sinConexion.desconectar();
    sinConexion.ejecutar('registroProduccion.iniciarFase', ['PROC-042', 'centHorMasa', 'evargas']);
    sinConexion.ejecutar('registroProduccion.guardarParametros', [[{ tipo: 'Centrifugado', velocidad: 3500 }], 'PROC-042', 'evargas', 'centHorMasa']);
    expect(sinConexion.pendientes().map((op) => op.operacion)).toEqual([
      'registroProduccion.iniciarFase', 'registroProduccion.guardarParametros',
    ]);

    sinConexion.reconectar();
    const fase = entorno.almacen.datos.procesos.find((p) => p.codigo === 'PROC-042').fases.find((f) => f.id === 'centHorMasa');
    expect(fase.fechaInicio).not.toBeNull();
    expect(fase.parametros.at(-1).velocidad).toBe(3500);
  });

  it('si una regla de negocio lo impide, avisa y no guarda nada en la cola', () => {
    sinConexion.desconectar();
    expect(() => sinConexion.ejecutar('registroProduccion.guardarParametros', [[{ tipo: 'Temperatura', temperaturaMasa: 25 }], 'PROC-042', 'cmendoza', 'batido']))
      .toThrow('no permite registrar parámetros');
    expect(sinConexion.pendientes()).toEqual([]);
  });

  it('la cola sobrevive a una recarga de la página', () => {
    sinConexion.desconectar();
    sinConexion.ejecutar('registroProduccion.guardarParametros', temperatura(28));
    expect(JSON.parse(almacenCola.getItem(claveCola('planta'))).operaciones).toHaveLength(1);

    // Recarga: la página vuelve a iniciar el modo con la misma cola
    sinConexion.iniciarModoSinConexion({ dispositivo: 'planta', almacen: almacenCola });
    expect(sinConexion.estaSinConexion()).toBe(true);
    expect(batidoVisible().parametros.at(-1).temperaturaMasa).toBe(28);
    sinConexion.reconectar();
    expect(batidoCompartido().parametros.at(-1).temperaturaMasa).toBe(28);
  });

  it('descarta al reconectar lo que ya no se puede aplicar y lo informa', () => {
    sinConexion.desconectar();
    sinConexion.ejecutar('gestionIncidencias.registrarIncidencia', [{
      tipo: 'Rotura', zona: 'Tolva', recurso: 'tolva:Tolva 1', gravedad: 'media', descripcion: 'Desde la tablet', resuelta: false,
    }, null, 'cmendoza']);
    // Mientras tanto, la oficina registra otra incidencia abierta en la Tolva 1
    entorno.almacen.datos.incidencias.unshift({ id: 'INC-150', tipo: 'Avería', zona: 'Tolva', tolva: 'Tolva 1', origen: 'Manual', fechaHoraIncidencia: '2026-12-19 22:45', fechaHoraResolucion: null, autor: 'Antonio Herrera', descripcion: 'Desde la oficina' });

    const { aplicadas, fallidas } = sinConexion.reconectar();
    expect(aplicadas).toEqual([]);
    expect(fallidas[0].mensaje).toContain('ya tiene abierta la incidencia INC-150');
    expect(sinConexion.pendientes()).toEqual([]);
  });

  it('deshace los cambios que no pasan por la cola, para que no se pierdan sin avisar', () => {
    sinConexion.desconectar();
    obtenerAlmacen().datos.tolvas[0].kg = 0; // la interfaz toca los datos directamente
    expect(sinConexion.trasAccion()).toBe(false);
    expect(obtenerAlmacen().datos.tolvas[0].kg).toBe(18400);
  });
});

describe('avisos a la interfaz y datos de demostración', () => {
  it('avisa de cada cambio de estado hasta que se deja de escuchar', () => {
    const motivos = [];
    const dejarDeEscuchar = sinConexion.alCambiar((motivo) => motivos.push(motivo));
    sinConexion.desconectar();
    sinConexion.ejecutar('registroProduccion.guardarParametros', temperatura(25));
    sinConexion.reconectar();
    expect(motivos).toEqual(['desconectado', 'encolada', 'reconectado']);

    dejarDeEscuchar();
    sinConexion.desconectar();
    expect(motivos).toHaveLength(3);
  });

  it('al restablecer los datos de demostración olvida lo pendiente y vuelve a los datos compartidos', () => {
    sinConexion.desconectar();
    sinConexion.ejecutar('registroProduccion.guardarParametros', temperatura(28));
    sinConexion.olvidarPendientes();

    expect(sinConexion.pendientes()).toEqual([]);
    expect(sinConexion.estaSinConexion()).toBe(false);
    expect(obtenerAlmacen()).toBe(entorno.almacen);
    expect(sinConexion.almacenCompartido()).toBe(entorno.almacen);
    expect(batidoVisible().parametros.some((p) => p.tipo === 'Temperatura')).toBe(false);
  });
});
