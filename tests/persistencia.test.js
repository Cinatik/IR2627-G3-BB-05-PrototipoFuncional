import { describe, expect, it, vi } from 'vitest';
import { CLAVE_ALMACEN, VERSION_ESQUEMA, crearAlmacenDatos } from '../src/datos/persistencia.js';
import { crearEstadoInicial } from '../src/datos/semilla.js';

/** localStorage en memoria. */
function almacenEnMemoria(inicial = {}) {
  const valores = new Map(Object.entries(inicial));
  return {
    getItem: (clave) => (valores.has(clave) ? valores.get(clave) : null),
    setItem: (clave, valor) => valores.set(clave, String(valor)),
    removeItem: (clave) => valores.delete(clave),
  };
}

function eventoStorage(key) {
  return Object.assign(new Event('storage'), { key });
}

const leer = (almacen) => JSON.parse(almacen.getItem(CLAVE_ALMACEN));

describe('persistencia de datos', () => {
  it('sin datos guardados carga la semilla y la guarda con la versión de esquema', () => {
    const almacen = almacenEnMemoria();
    const datos = crearAlmacenDatos({ almacen, ventana: null });

    expect(datos.datos).toEqual(crearEstadoInicial());
    expect(leer(almacen).version).toBe(VERSION_ESQUEMA);
    expect(leer(almacen).datos).toEqual(crearEstadoInicial());
  });

  it('los cambios guardados sobreviven a una recarga', () => {
    const almacen = almacenEnMemoria();
    const pagina = crearAlmacenDatos({ almacen, ventana: null });
    pagina.datos.incidencias.unshift({ id: 'INC-999', tipo: 'Prueba' });
    expect(pagina.guardar()).toBe(true);

    const recargada = crearAlmacenDatos({ almacen, ventana: null });
    expect(recargada.datos.incidencias[0].id).toBe('INC-999');
  });

  it('no reescribe el almacén si los datos no han cambiado', () => {
    const almacen = almacenEnMemoria();
    const pagina = crearAlmacenDatos({ almacen, ventana: null });
    const setItem = vi.spyOn(almacen, 'setItem');

    expect(pagina.guardar()).toBe(false);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('descarta datos dañados o de otra versión de esquema', () => {
    const danyados = almacenEnMemoria({ [CLAVE_ALMACEN]: '{no es json' });
    expect(crearAlmacenDatos({ almacen: danyados, ventana: null }).datos).toEqual(crearEstadoInicial());

    const otraVersion = almacenEnMemoria({
      [CLAVE_ALMACEN]: JSON.stringify({ version: VERSION_ESQUEMA + 1, datos: { tolvas: [] } }),
    });
    expect(crearAlmacenDatos({ almacen: otraVersion, ventana: null }).datos).toEqual(crearEstadoInicial());
  });

  it('restablecer vuelve a los datos de demostración y avisa', () => {
    const almacen = almacenEnMemoria();
    const pagina = crearAlmacenDatos({ almacen, ventana: null });
    pagina.datos.tolvas.length = 0;
    pagina.guardar();
    const oyente = vi.fn();
    pagina.alCambiar(oyente);

    pagina.restablecer();

    expect(pagina.datos).toEqual(crearEstadoInicial());
    expect(leer(almacen).datos).toEqual(crearEstadoInicial());
    expect(oyente).toHaveBeenCalledWith(pagina.datos, 'restablecido');
  });

  it('recoge los cambios que guarda otra pestaña', () => {
    const almacen = almacenEnMemoria();
    const ventana = new EventTarget();
    const movil = crearAlmacenDatos({ almacen, ventana: null });
    const gerencia = crearAlmacenDatos({ almacen, ventana });
    const oyente = vi.fn();
    gerencia.alCambiar(oyente);

    movil.datos.alertas.unshift({ id: 99, title: 'Temperatura excedida' });
    movil.guardar();
    ventana.dispatchEvent(eventoStorage(CLAVE_ALMACEN));

    expect(gerencia.datos.alertas[0].id).toBe(99);
    expect(oyente).toHaveBeenCalledWith(gerencia.datos, 'otraPestanya');
  });

  it('ignora los eventos storage de otras claves', () => {
    const ventana = new EventTarget();
    const pagina = crearAlmacenDatos({ almacen: almacenEnMemoria(), ventana });
    const oyente = vi.fn();
    pagina.alCambiar(oyente);

    ventana.dispatchEvent(eventoStorage('otra-clave'));

    expect(oyente).not.toHaveBeenCalled();
  });

  it('si el navegador no deja guardar, conserva los datos en memoria', () => {
    const almacen = almacenEnMemoria();
    const pagina = crearAlmacenDatos({ almacen, ventana: null });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    almacen.setItem = () => {
      throw new Error('QuotaExceededError');
    };

    pagina.datos.trasvases.push({ codigo: 'TRV-1' });

    expect(pagina.guardar()).toBe(false);
    expect(pagina.datos.trasvases).toHaveLength(1);
  });
});
