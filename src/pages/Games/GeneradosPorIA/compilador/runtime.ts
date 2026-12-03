/**
 * Runtime de ejecución del pseudocódigo PSeInt.
 *
 * Última fase del motor: toma el JS generado por el transpilador, lo
 * envuelve con las funciones incorporadas (Raiz, Azar, Longitud...), el
 * límite de pasos anti-bucle-infinito y los callbacks de UI (consola,
 * entrada del usuario y capturas del modo película), y lo ejecuta de
 * forma asíncrona.
 */
import { ejecutarPseudo } from './compilador';
import { MAX_PASOS } from './tipos';
import type {
    CallbacksEjecucion,
    ResultadoEjecucion,
} from './tipos';

/**
 * Funciones incorporadas de PSeInt disponibles para el usuario (Raiz,
 * Azar, Longitud, Subcadena, etc.). Se inyectan como constantes dentro
 * del cuerpo generado por ejecutarPseudocodigo.
 */
const FUNCIONES_INCORPORADAS = `
    const PI = Math.PI;
    const pi = Math.PI;
    const longitud = (s) => String(s).length;
    const mayusculas = (s) => String(s).toUpperCase();
    const minusculas = (s) => String(s).toLowerCase();
    const concatenar = (...args) => args.map(String).join('');
    const subcadena = (s, ini, fin) => {
        const cad = String(s);
        const i = Number(ini) - 1;
        const f = fin === undefined ? cad.length : Number(fin);
        if (i < 0 || i >= cad.length) return '';
        return cad.slice(i, f);
    };
    const convertiranumero = (s) => {
        const n = parseFloat(String(s).trim().replace(',', '.'));
        return Number.isNaN(n) ? 0 : n;
    };
    const convertiratexto = (n) => String(n);
    const recortar = (s) => String(s).trim();
    const remplazar = (s, patron, reemplazo) =>
        String(s).split(String(patron)).join(String(reemplazo));
    const buscar = (s, buscado) => {
        const p = String(s).indexOf(String(buscado));
        return p === -1 ? 0 : p + 1;
    };
    const azar = (n) => Math.floor(Math.random() * Number(n));
    const aleatorio = (min, max) => {
        const a = Math.ceil(Number(min));
        const b = Math.floor(Number(max));
        return Math.floor(Math.random() * (b - a + 1)) + a;
    };
    const redondear = (n) => Math.round(Number(n));
    const truncar = (n) => Math.trunc(Number(n));
    const raiz = (n) => Math.sqrt(Number(n));
    const rc = raiz;
    const abs = (n) => Math.abs(Number(n));
    const potencia = (b, e) => Math.pow(Number(b), Number(e));
    const sen = (n) => Math.sin(Number(n));
    const cos = (n) => Math.cos(Number(n));
    const tan = (n) => Math.tan(Number(n));
    const log = (n) => Math.log(Number(n));
    const exp = (n) => Math.exp(Number(n));
    const esnumero = (s) => {
        const n = parseFloat(String(s).trim().replace(',', '.'));
        return !Number.isNaN(n);
    };
    const limpiarpantalla = () => {
        salida.length = 0;
        callbacks.imprimir('[Pantalla limpiada]');
    };
`;

/**
 * Punto de entrada del motor: compila el pseudocódigo y lo ejecuta.
 *
 * Flujo: ejecutarPseudo() transpila PSeInt → JS; el JS se arma con las
 * funciones incorporadas, el control de bucles infinitos (__paso con
 * MAX_PASOS) y los puentes al UI (__escribir → consola, __leer → modal
 * de entrada, __debug → modo película con throttle 300 + 1/1000).
 * Devuelve { salida, error } en lugar de lanzar: los errores de sintaxis
 * y de ejecución llegan como string en 'error'.
 */
export async function ejecutarPseudocodigo(
    codigo: string,
    callbacks: CallbacksEjecucion
): Promise<ResultadoEjecucion> {
    let fuente: string;
    try {
        fuente = ejecutarPseudo(codigo, Boolean(callbacks.onEstado));
    } catch (err) {
        return {
            salida: [],
            error: err instanceof Error ? err.message : String(err),
        };
    }

    const cuerpo = `
    let __pasos = 0;
    const __MAX_PASOS = ${MAX_PASOS};
    const __paso = () => {
        __pasos++;
        if (__pasos > __MAX_PASOS) {
            throw new Error('Se superó el límite de ${MAX_PASOS} pasos. ¿Tienes un bucle infinito?');
        }
    };
    const __arrGet = (arr, nombre, numLinea, ...indices) => {
        if (!Array.isArray(arr)) {
            throw new Error('Error en la línea ' + numLinea + ': la variable \\'' + nombre + '\\' no es un arreglo o no ha sido dimensionada.');
        }
        if (indices.length === 1) {
            const idx = Math.trunc(Number(indices[0]));
            if (Number.isNaN(idx) || idx < 1 || idx > arr.length) {
                throw new Error('Error en la línea ' + numLinea + ': subíndice (' + indices[0] + ') fuera de rango (1...' + arr.length + ') en el arreglo \\'' + nombre + '\\'.');
            }
            return arr[idx - 1];
        }
        if (indices.length === 2) {
            const f = Math.trunc(Number(indices[0]));
            if (Number.isNaN(f) || f < 1 || f > arr.length) {
                throw new Error('Error en la línea ' + numLinea + ': subíndice de fila (' + indices[0] + ') fuera de rango (1...' + arr.length + ') en la matriz \\'' + nombre + '\\'.');
            }
            const fila = arr[f - 1];
            if (!Array.isArray(fila)) {
                throw new Error('Error en la línea ' + numLinea + ': dimensión inválida en la matriz \\'' + nombre + '\\'.');
            }
            const c = Math.trunc(Number(indices[1]));
            if (Number.isNaN(c) || c < 1 || c > fila.length) {
                throw new Error('Error en la línea ' + numLinea + ': subíndice de columna (' + indices[1] + ') fuera de rango (1...' + fila.length + ') en la matriz \\'' + nombre + '\\'.');
            }
            return fila[c - 1];
        }
        return arr;
    };
    const __arrSet = (arr, nombre, valor, numLinea, ...indices) => {
        if (!Array.isArray(arr)) {
            throw new Error('Error en la línea ' + numLinea + ': la variable \\'' + nombre + '\\' no es un arreglo o no ha sido dimensionada.');
        }
        if (indices.length === 1) {
            const idx = Math.trunc(Number(indices[0]));
            if (Number.isNaN(idx) || idx < 1 || idx > arr.length) {
                throw new Error('Error en la línea ' + numLinea + ': subíndice (' + indices[0] + ') fuera de rango (1...' + arr.length + ') en el arreglo \\'' + nombre + '\\'.');
            }
            arr[idx - 1] = valor;
            return valor;
        }
        if (indices.length === 2) {
            const f = Math.trunc(Number(indices[0]));
            if (Number.isNaN(f) || f < 1 || f > arr.length) {
                throw new Error('Error en la línea ' + numLinea + ': subíndice de fila (' + indices[0] + ') fuera de rango (1...' + arr.length + ') en la matriz \\'' + nombre + '\\'.');
            }
            const fila = arr[f - 1];
            if (!Array.isArray(fila)) {
                throw new Error('Error en la línea ' + numLinea + ': dimensión inválida en la matriz \\'' + nombre + '\\'.');
            }
            const c = Math.trunc(Number(indices[1]));
            if (Number.isNaN(c) || c < 1 || c > fila.length) {
                throw new Error('Error en la línea ' + numLinea + ': subíndice de columna (' + indices[1] + ') fuera de rango (1...' + fila.length + ') en la matriz \\'' + nombre + '\\'.');
            }
            fila[c - 1] = valor;
            return valor;
        }
        return valor;
    };
    const __validarAsignacion = (nombre, tipo, valor, numLinea) => {
        let valido = true;
        if (tipo === 'entero') {
            valido = typeof valor === 'number' && Number.isInteger(valor);
        } else if (tipo === 'real' || tipo === 'numerico') {
            valido = typeof valor === 'number' && Number.isFinite(valor);
        } else if (tipo === 'caracter' || tipo === 'cadena') {
            valido = typeof valor === 'string';
        } else if (tipo === 'logico') {
            valido = typeof valor === 'boolean';
        }
        if (!valido) {
            const recibido =
                typeof valor === 'number'
                    ? Number.isInteger(valor)
                        ? 'Entero'
                        : 'Real'
                    : typeof valor === 'boolean'
                      ? 'Logico'
                      : typeof valor === 'string'
                        ? 'Cadena'
                        : 'desconocido';
            const esperado =
                tipo === 'caracter' || tipo === 'cadena'
                    ? 'Cadena'
                    : tipo === 'logico'
                      ? 'Logico'
                      : tipo === 'numerico'
                        ? 'Numerico'
                        : tipo === 'entero'
                          ? 'Entero'
                          : 'Real';
            throw new Error(
                'Advertencia de tipos en la línea ' +
                    numLinea +
                    ': "' +
                    nombre +
                    '" espera ' +
                    esperado +
                    ', pero recibió ' +
                    recibido +
                    '.'
            );
        }
        return valor;
    };
    const __limpiarPantalla = () => {
        salida.length = 0;
        callbacks.imprimir('[Pantalla limpiada]');
    };
    const __esperar = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, Number(ms))));
    const __esperarTecla = async () => {
        if (callbacks.pedirEntrada) {
            await callbacks.pedirEntrada('tecla', 'cadena', 'Presiona Aceptar para continuar...');
        } else {
            await __esperar(300);
        }
    };
    let __debugPaso = 0;
    let __debugUltimo = '';
    let __ultimoEstadoOmitido = null;
    const __variablesAsignadas = new Set();
    const __evaluacionesPendientes = [];
    const __textoDebug = (valor) =>
        typeof valor === 'boolean' ? (valor ? 'VERDADERO' : 'FALSO') : String(valor);
    const __registrarDestinoAsignado = (destino) => {
        const coincidencia = String(destino || '')
            .trim()
            .match(/^([A-Za-zÀ-ÿ_][A-Za-zÀ-ÿ0-9_]*)/);
        if (coincidencia) __variablesAsignadas.add(coincidencia[1].toLowerCase());
    };
    const __registrarAsignaciones = (instruccion, evento) => {
        const texto = String(instruccion || '').trim();
        const minTexto = texto.toLowerCase();

        if (evento === 'lectura' && minTexto.startsWith('leer')) {
            const destinos = texto.slice(4);
            let inicio = 0;
            let nivelCorchetes = 0;
            for (let i = 0; i <= destinos.length; i++) {
                const caracter = destinos[i];
                if (caracter === '[') nivelCorchetes++;
                if (caracter === ']') {
                    nivelCorchetes = Math.max(0, nivelCorchetes - 1);
                }
                if (
                    (caracter === ',' && nivelCorchetes === 0) ||
                    i === destinos.length
                ) {
                    __registrarDestinoAsignado(destinos.slice(inicio, i));
                    inicio = i + 1;
                }
            }
            return;
        }

        if (minTexto.startsWith('para ')) {
            const operador = texto.indexOf('<-');
            if (operador > 0) {
                __registrarDestinoAsignado(texto.slice(5, operador));
            }
            return;
        }

        if (evento === 'asignacion') {
            const operador = texto.indexOf('<-');
            if (operador > 0) {
                __registrarDestinoAsignado(texto.slice(0, operador));
            }
        }
    };
    const __registrarEvaluacion = (expresion, valor) => {
        __evaluacionesPendientes.push({ expresion, valor: __textoDebug(valor) });
        return valor;
    };
    const __tomarEvaluaciones = () => __evaluacionesPendientes.splice(0);
    const __emitirEstadoOmitido = () => {
        if (!callbacks.onEstado || !__ultimoEstadoOmitido) return;
        const pendiente = __ultimoEstadoOmitido;
        __ultimoEstadoOmitido = null;
        if (pendiente.huella !== __debugUltimo) {
            __debugUltimo = pendiente.huella;
            callbacks.onEstado(pendiente.estado);
        }
    };
    const __debug = (pares, numLinea, instruccion, iteraciones, evento, evaluaciones, salidaActual) => {
        if (!callbacks.onEstado) return;
        __debugPaso++;
        __registrarAsignaciones(instruccion, evento);
        const variables = [];
        for (const par of pares) {
            if (par[1] === undefined) continue;
            variables.push({ nombre: par[0], valor: typeof par[1] === 'boolean' ? (par[1] ? 'VERDADERO' : 'FALSO') : String(par[1]) });
        }
        // Sin cambios desde la última captura: no se reenvía al panel
        // (la línea cuenta como cambio para resaltar la línea en ejecución)
        const huella =
            (numLinea ?? 0) +
            '|' +
            JSON.stringify(variables) +
            '|' +
            JSON.stringify(iteraciones) +
            '|' +
            JSON.stringify([...__variablesAsignadas]) +
            '|' +
            JSON.stringify(evaluaciones) +
            '|' +
            evento +
            '|' +
            salidaActual;
        const estado = {
            paso: __debugPaso,
            linea: numLinea,
            instruccion,
            evento,
            iteraciones,
            evaluaciones,
            salida: salidaActual,
            variablesAsignadas: [...__variablesAsignadas],
            variables,
        };
        // Para programas con cientos de miles de pasos solo se
        // reenvían al panel los primeros 300 pasos y luego 1 de cada 1000,
        // conservando siempre las salidas y el último estado omitido.
        const esEventoPrioritario = evento === 'salida';
        if (__debugPaso > 300 && __debugPaso % 1000 !== 0 && !esEventoPrioritario) {
            __ultimoEstadoOmitido = { huella, estado };
            return;
        }
        if (huella === __debugUltimo) return;
        __ultimoEstadoOmitido = null;
        __debugUltimo = huella;
        callbacks.onEstado(estado);
    };
    const __evaluarCondicion = (pares, numLinea, instruccion, iteraciones, expresion, valor) => {
        const evaluaciones = __tomarEvaluaciones();
        const etiquetaNormalizada = expresion.replace(/^\\((.*)\\)$/, '$1');
        if (!evaluaciones.some((e) => e.expresion === etiquetaNormalizada)) {
            evaluaciones.push({
                expresion: etiquetaNormalizada,
                valor: __textoDebug(valor),
            });
        }
        __debug(pares, numLinea, instruccion, iteraciones, 'condicion', evaluaciones);
        return Boolean(valor);
    };
    const __ultimoMensaje = { valor: '' };
    const __leer = async (nombre, tipo, numLinea) => {
        __emitirEstadoOmitido();
        const valor = await callbacks.pedirEntrada(
            nombre,
            tipo,
            __ultimoMensaje.valor
        );
        return convertir(valor, tipo, nombre, numLinea);
    };
    const __escribir = (...args) => {
        const texto = args
            .map(a => typeof a === 'boolean' ? (a ? 'VERDADERO' : 'FALSO') : String(a))
            .join(' ');
        __ultimoMensaje.valor = texto;
        callbacks.imprimir(texto);
        salida.push(texto);
    };
${FUNCIONES_INCORPORADAS}
try {
${fuente}
} finally {
    __emitirEstadoOmitido();
}
`;

    let fn: Function;
    try {
        // eslint-disable-next-line no-new-func
        fn = new Function(
            'callbacks',
            'salida',
            'convertir',
            `return (async () => { ${cuerpo} })();`
        );
    } catch (err) {
        return {
            salida: [],
            error: err instanceof Error ? err.message : String(err),
        };
    }

    const salida: string[] = [];
    try {
        await fn(callbacks, salida, convertir);
        return { salida };
    } catch (err) {
        return {
            salida,
            error: err instanceof Error ? err.message : String(err),
        };
    }
}

/**
 * Convierte el texto ingresado por el usuario al tipo PSeInt declarado
 * (entero, real, logico, cadena/caracter). Valida las entradas tipadas
 * y acepta coma decimal en valores numericos.
 */
function convertir(
    valor: unknown,
    tipo: string,
    nombre = 'variable',
    numLinea?: number
): unknown {
    const v = String(valor ?? '').trim();
    const numero = v.replace(',', '.');
    const esNumeroValido = /^[+-]?\d+(?:\.\d*)?(?:e[+-]?\d+)?$/i.test(numero);
    const errorTipo = (esperado: string): never => {
        throw new Error(
            `Advertencia de tipos${numLinea ? ` en la línea ${numLinea}` : ''}: el valor "${v}" leído para "${nombre}" no es válido para ${esperado}.`
        );
    };
    if (tipo === 'entero') {
        if (!/^[+-]?\d+$/.test(v)) return errorTipo('Entero');
        return Number(v);
    }
    if (tipo === 'real' || tipo === 'numerico') {
        if (!esNumeroValido) return errorTipo(tipo === 'real' ? 'Real' : 'Numerico');
        const n = Number(numero);
        if (!Number.isFinite(n)) return errorTipo(tipo === 'real' ? 'Real' : 'Numerico');
        return n;
    }
    if (tipo === 'logico' || tipo === 'bool' || tipo === 'boolean') {
        if (/^(s|si|verdadero|true|v|1)$/i.test(v)) return true;
        if (/^(n|no|falso|false|f|0)$/i.test(v)) return false;
        return errorTipo('Logico');
    }
    if (tipo === 'cadena' || tipo === 'texto' || tipo === 'caracter') {
        return String(valor ?? '');
    }
    if (/^(verdadero|falso|true|false)$/i.test(v.trim())) {
        return /^(verdadero|true)$/i.test(v.trim());
    }
    if (esNumeroValido) {
        const flexible = Number(numero);
        return Number.isFinite(flexible) ? flexible : v;
    }
    return String(valor ?? '');
}

export default ejecutarPseudocodigo;
