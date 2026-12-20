import { beforeEach, describe, expect, it } from 'vitest';
import * as incidencias from '../src/servicios/gestionIncidencias.js';
import * as usuarios from '../src/servicios/usuarios.js';
import { prepararDatosDemostracion } from './ayudas.js';

let entorno;
beforeEach(() => {
  entorno = prepararDatosDemostracion();
});

const cuenta = (extra = {}) => ({
  nombreCompleto: 'Lucía Prieto', nombreUsuario: 'lprieto', email: 'lucia@ejemplo.es', numeroTelefono: '600-000-000',
  pin: '4321', rol: 'operarioPatio', contrasenya: 'inicial', ...extra,
});

describe('acceso (RQNF-013)', () => {
  it('identifica con PIN y abre la sesión: el usuario anterior de la tablet deja de estar activo', () => {
    const usuario = usuarios.identificarPorPin('2211', 'noelia');
    expect(usuario.nombreUsuario).toBe('evargas');
    expect(usuarios.obtenerUsuario('noelia').activo).toBe(false);
    expect(() => usuarios.comprobarPin('9999')).toThrow('PIN incorrecto');
  });

  it('al cerrar la sesión el usuario deja de estar activo y de recibir alertas (REGN-011)', () => {
    expect(usuarios.cerrarSesion('cmendoza').activo).toBe(false);
    expect(incidencias.destinatariosAlertas().map((u) => u.nombreUsuario)).toEqual(['evargas', 'noelia', 'aherrera']);
  });

  it('la oficina es solo para el gerente', () => {
    expect(usuarios.iniciarSesionOficina('antonio@ejemplo.es', 'purisima2026').activo).toBe(true);
    expect(() => usuarios.comprobarAccesoOficina('carlos@ejemplo.es', 'purisima2026')).toThrow('solo para el gerente');
    expect(() => usuarios.comprobarAccesoOficina('antonio@ejemplo.es', 'otra')).toThrow('incorrectos');
  });
});

describe('gestión de usuarios (solo el gerente, RQNF-015)', () => {
  it('crea una cuenta inactiva', () => {
    const nueva = usuarios.guardarUsuario(cuenta(), null, 'aherrera');
    expect(nueva).toMatchObject({ nombreUsuario: 'lprieto', activo: false, contrasenya: 'inicial' });
  });

  it('exige PIN de 4 dígitos sin repetir y nombre de usuario único', () => {
    expect(() => usuarios.guardarUsuario(cuenta({ pin: '12' }), null, 'aherrera')).toThrow('4 dígitos');
    expect(() => usuarios.guardarUsuario(cuenta({ pin: '1111' }), null, 'aherrera')).toThrow('Ese PIN ya lo usa otro usuario');
    expect(() => usuarios.guardarUsuario(cuenta({ nombreUsuario: 'NOELIA' }), null, 'aherrera')).toThrow('ya existe');
  });

  it('al editar, la contraseña solo cambia si se indica', () => {
    const editada = usuarios.guardarUsuario(cuenta({ nombreCompleto: 'Carlos Mendoza', nombreUsuario: 'cmendoza', pin: '1111', contrasenya: '' }), 'cmendoza', 'aherrera');
    expect(editada.contrasenya).toBe('purisima2026');
  });

  it('un operario no gestiona usuarios', () => {
    expect(() => usuarios.guardarUsuario(cuenta(), null, 'noelia')).toThrow('no permite gestionar usuarios');
  });
});

describe('perfil propio', () => {
  it('solo el gerente cambia su rol', () => {
    const elena = usuarios.actualizarPerfil('evargas', { ...cuenta({ nombreCompleto: 'Elena Vargas', nombreUsuario: 'evargas', pin: '2211', rol: 'gerente' }) });
    expect(elena.rol).toBe('operarioMolino');
  });

  it('si cambia el nombre de usuario, sus alertas le siguen llegando', () => {
    const antes = incidencias.alertasDeUsuario('noelia').length;
    usuarios.actualizarPerfil('noelia', { nombreCompleto: 'Noelia Morales', nombreUsuario: 'nmorales', email: 'noelia@ejemplo.es', numeroTelefono: '1', pin: '2222' });
    expect(incidencias.alertasDeUsuario('nmorales')).toHaveLength(antes);
  });
});
