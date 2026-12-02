/**
 * Parser de expresiones PSeInt.
 *
 * Segunda fase del compilador: convierte una lista de tokens de expresión
 * en JavaScript ejecutable, validando paréntesis/corchetes y aplicando la
 * semántica de PSeInt (MOD, DIV, ^, Verdadero/Falso, índices 1-based).
 */
import { normVar } from './tokenizador';
import type { Linea, Token } from './tipos';

export /**
 * Parser recursivo descendente de expresiones PSeInt → JavaScript.
 *
 * Respeta la precedencia: O/Y lógicos, comparaciones, +/-, * / MOD / DIV,
 * potencia ^, unarios (NO, signo) y primarios (números, cadenas,
 * paréntesis, Verdadero/Falso, llamadas a funciones y arreglos indexados).
 * Emite `await` en las llamadas a funciones porque el runtime es asíncrono.
 * Los errores de paréntesis/corchetes sin cerrar llevan el número de línea
 * si la expresión se construyó con la línea de origen.
 */
class Expresion {
    private toks: Token[];
    private pos = 0;
    // Línea de origen para mensajes de error precisos (opcional).
    private linea?: Linea;
    private capturarEvaluaciones: boolean;

    constructor(
        toks: Token[],
        linea?: Linea,
        capturarEvaluaciones = false
    ) {
        this.toks = toks;
        this.linea = linea;
        this.capturarEvaluaciones = capturarEvaluaciones;
    }

    private registrarEvaluacion(
        expresion: string,
        etiquetaOrigen = expresion
    ): string {
        if (!this.capturarEvaluaciones) return expresion;
        const etiqueta = this.formatearEtiqueta(
            this.limpiarRegistros(etiquetaOrigen).replace(
                /^\((.*)\)$/,
                '$1'
            )
        );
        return `__registrarEvaluacion(${JSON.stringify(etiqueta)}, ${expresion})`;
    }

    private formatearEtiqueta(expresion: string): string {
        let resultado = '';
        let comilla: string | null = null;
        let escape = false;

        for (const caracter of expresion) {
            if (comilla) {
                resultado += caracter;
                if (escape) {
                    escape = false;
                } else if (caracter === '\\') {
                    escape = true;
                } else if (caracter === comilla) {
                    comilla = null;
                }
            } else if (caracter === '"' || caracter === "'") {
                comilla = caracter;
                resultado += caracter;
            } else if (caracter === '%') {
                resultado += ' MOD ';
            } else {
                resultado += caracter;
            }
        }

        return resultado.replace(/\s+/g, ' ').trim();
    }

    private limpiarRegistros(expresion: string): string {
        const prefijo = '__registrarEvaluacion(';
        let resultado = '';
        let indice = 0;

        while (indice < expresion.length) {
            if (expresion[indice] === '"' || expresion[indice] === "'") {
                const comilla = expresion[indice];
                let cursor = indice + 1;
                let escape = false;
                while (cursor < expresion.length) {
                    const caracter = expresion[cursor];
                    if (escape) {
                        escape = false;
                    } else if (caracter === '\\') {
                        escape = true;
                    } else if (caracter === comilla) {
                        cursor++;
                        break;
                    }
                    cursor++;
                }
                resultado += expresion.slice(indice, cursor);
                indice = cursor;
                continue;
            }
            if (!expresion.startsWith(prefijo, indice)) {
                resultado += expresion[indice];
                indice++;
                continue;
            }

            const inicioArgumentos = indice + prefijo.length;
            let profundidad = 1;
            let coma = -1;
            let comilla: string | null = null;
            let escape = false;
            let fin = -1;

            for (let cursor = inicioArgumentos; cursor < expresion.length; cursor++) {
                const caracter = expresion[cursor];
                if (comilla) {
                    if (escape) {
                        escape = false;
                    } else if (caracter === '\\') {
                        escape = true;
                    } else if (caracter === comilla) {
                        comilla = null;
                    }
                    continue;
                }
                if (caracter === '"' || caracter === "'") {
                    comilla = caracter;
                } else if (caracter === '(') {
                    profundidad++;
                } else if (caracter === ')') {
                    profundidad--;
                    if (profundidad === 0) {
                        fin = cursor;
                        break;
                    }
                } else if (caracter === ',' && profundidad === 1) {
                    coma = cursor;
                }
            }

            if (coma < 0 || fin < 0) {
                resultado += expresion[indice];
                indice++;
                continue;
            }
            resultado += this.limpiarRegistros(
                expresion.slice(coma + 1, fin).trim()
            );
            indice = fin + 1;
        }

        return resultado;
    }

    /** Error de sintaxis con número de línea (si se conoce la línea). */
    private error(mensaje: string): never {
        if (this.linea) {
            throw new Error(
                `Error de sintaxis en la línea ${this.linea.numero}: ${mensaje}`
            );
        }
        throw new Error(`Error de sintaxis: ${mensaje}`);
    }

    /** Analiza la expresión completa y devuelve su equivalente en JS. */
    parse(): string {
        return this.or();
    }

    /**
     * Analiza una lista de expresiones separadas por comas
     * (usado por Escribir, los argumentos de llamada y las etiquetas Caso).
     */
    argumentos(): string[] {
        const args: string[] = [];
        if (this.actual() && this.actual()?.val !== ',') {
            args.push(this.parse());
            while (this.actual()?.val === ',') {
                this.pos++;
                args.push(this.parse());
            }
        }
        return args;
    }

    private or(): string {
        let izq = this.and();
        while (this.esLogico()) {
            const esO = normVar(this.actual()?.val ?? '') === 'o';
            this.pos++;
            const der = this.and();
            if (der === '') {
                this.error(
                    `falta una expresión después de '${esO ? 'O' : 'Y'}'.`
                );
            }
            izq = this.registrarEvaluacion(
                `(${izq} ${esO ? '||' : '&&'} ${der})`
            );
        }
        return izq;
    }

    private and(): string {
        let izq = this.comparacion();
        while (this.esLogico()) {
            const esY = normVar(this.actual()?.val ?? '') === 'y';
            this.pos++;
            const der = this.comparacion();
            if (der === '') {
                this.error(
                    `falta una expresión después de '${esY ? 'Y' : 'O'}'.`
                );
            }
            izq = this.registrarEvaluacion(
                `(${izq} ${esY ? '&&' : '||'} ${der})`
            );
        }
        return izq;
    }

    private esLogico(): boolean {
        const t = this.actual();
        if (!t || t.tipo !== 'word') {
            return false;
        }
        const v = normVar(t.val);
        return v === 'y' || v === 'o';
    }

    private comparacion(): string {
        let izq = this.suma();
        while (
            this.actual() &&
            this.actual()?.tipo === 'punt' &&
            ['<', '>', '<=', '>=', '<>', '=', '=='].includes(
                this.actual()?.val ?? ''
            )
        ) {
            const op = this.actual()?.val ?? '';
            this.pos++;
            const der = this.suma();
            if (der === '') {
                this.error(`falta una expresión después de '${op}'.`);
            }
            let jsOp: string;
            if (op === '<>') {
                jsOp = '!==';
            } else if (op === '==' || op === '=') {
                jsOp = '===';
            } else if (op === '<' || op === '>') {
                jsOp = op;
            } else {
                jsOp = op;
            }
            izq = this.registrarEvaluacion(
                `(${izq} ${jsOp} ${der})`,
                `(${this.limpiarRegistros(izq)} ${op} ${this.limpiarRegistros(der)})`
            );
        }
        return izq;
    }

    private suma(): string {
        let izq = this.termino();
        while (
            this.actual() &&
            this.actual()?.tipo === 'punt' &&
            ['+', '-'].includes(this.actual()?.val ?? '')
        ) {
            const op = this.actual()?.val ?? '';
            this.pos++;
            const der = this.termino();
            if (der === '') {
                this.error(`falta una expresión después de '${op}'.`);
            }
            izq = `(${izq} ${op} ${der})`;
        }
        return izq;
    }

    private termino(): string {
        let izq = this.potencia();
        while (this.actual()) {
            const t = this.actual();
            if (!t) {
                break;
            }
            const esMult = t.tipo === 'punt' && ['*', '/', '%'].includes(t.val);
            const esDivMod =
                t.tipo === 'word' &&
                (normVar(t.val) === 'mod' || normVar(t.val) === 'div');
            if (!esMult && !esDivMod) {
                break;
            }
            this.pos++;
            const der = this.potencia();
            if (der === '') {
                this.error(
                    `falta una expresión después de '${t.val}'.`
                );
            }
            if (t.tipo === 'word' && normVar(t.val) === 'div') {
                izq = `Math.floor(${izq} / ${der})`;
            } else if (t.tipo === 'word' && normVar(t.val) === 'mod') {
                izq = this.registrarEvaluacion(
                    `(${izq} % ${der})`,
                    `(${this.limpiarRegistros(izq)} MOD ${this.limpiarRegistros(der)})`
                );
            } else {
                izq = `(${izq} ${t.val} ${der})`;
            }
        }
        return izq;
    }

    private potencia(): string {
        const izq = this.unario();
        if (this.actual()?.val === '^') {
            this.pos++;
            const der = this.potencia();
            if (der === '') {
                this.error("falta una expresión después de '^'.");
            }
            return `(${izq} ** ${der})`;
        }
        return izq;
    }

    private unario(): string {
        const t = this.actual();
        if (!t) {
            return '';
        }
        if (t.tipo === 'word' && normVar(t.val) === 'no') {
            this.pos++;
            const r = this.unario();
            if (r === '') {
                this.error("falta una expresión después de 'NO'.");
            }
            return `!(${r})`;
        }
        if (t.tipo === 'punt' && (t.val === '-' || t.val === '+')) {
            this.pos++;
            const r = this.unario();
            if (r === '') {
                this.error(`falta una expresión después de '${t.val}'.`);
            }
            return `(${t.val}(${r}))`;
        }
        return this.primario();
    }

    private primario(): string {
        const t = this.actual();
        if (!t) {
            return '';
        }
        if (t.tipo === 'num') {
            this.pos++;
            return t.val;
        }
        if (t.tipo === 'str') {
            this.pos++;
            return JSON.stringify(t.val);
        }
        if (t.tipo === 'punt' && t.val === '(') {
            this.pos++;
            const exp = this.parse();
            if (this.actual()?.val === ')') {
                this.pos++;
            } else {
                this.error('falta cerrar el paréntesis en la expresión.');
            }
            return `(${exp})`;
        }
        if (t.tipo === 'word') {
            const palabra = normVar(t.val);
            this.pos++;
            if (palabra === 'verdadero') {
                return 'true';
            }
            if (palabra === 'falso') {
                return 'false';
            }
            if (palabra === 'pi') {
                return 'Math.PI';
            }
            if (this.actual()?.val === '(') {
                this.pos++;
                const args = this.argumentos();
                if (this.actual()?.val === ')') {
                    this.pos++;
                } else {
                    this.error(
                        "falta cerrar el paréntesis después de los argumentos."
                    );
                }
                return `await ${palabra}(${args.join(', ')})`;
            }
            if (this.actual()?.val === '[') {
                return this.indizado(palabra);
            }
            return palabra;
        }
        return '';
    }

    /** Token actual (público para mensajes de error del Compilador). */
    actual(): Token | undefined {
        return this.toks[this.pos];
    }

    /** Avanza una posición (para palabras clave estructurales). */
    consumir(): void {
        this.pos++;
    }

    /** true si ya se consumieron todos los tokens de la expresión. */
    esFinal(): boolean {
        return this.pos >= this.toks.length;
    }

    /**
     * Parsea un destino indexado de arreglo: `arr[i]` o `mat[i, j]`.
     * Usado para asignaciones y lecturas con validación de límites.
     */
    analizarIndizado(): { nombre: string; indices: string[] } {
        const prim = this.actual();
        if (!prim || prim.tipo !== 'word') {
            this.error('se esperaba el nombre del arreglo.');
        }
        const nombre = normVar(prim.val);
        this.pos++;
        if (this.actual()?.val !== '[') {
            this.error("se esperaba '[' en el arreglo.");
        }
        this.pos++;
        const indices: string[] = [];
        while (this.actual() && this.actual()?.val !== ']') {
            indices.push(this.parse());
            if (this.actual()?.val === ',') {
                this.pos++;
            }
        }
        if (this.actual()?.val === ']') {
            this.pos++;
        } else {
            this.error('falta cerrar el corchete del arreglo.');
        }
        return { nombre, indices };
    }

    private indizado(palabra: string): string {
        this.pos++;
        const indices: string[] = [];
        while (this.actual() && this.actual()?.val !== ']') {
            const idx = this.parse();
            indices.push(idx);
            if (this.actual()?.val === ',') {
                this.pos++;
            }
        }
        if (this.actual()?.val === ']') {
            this.pos++;
        } else {
            this.error('falta cerrar el corchete del arreglo.');
        }
        const numLinea = this.linea?.numero ?? 0;
        return `__arrGet(${palabra}, '${palabra}', ${numLinea}, ${indices.join(', ')})`;
    }
}

export type TipoAnalizado =
    | 'entero'
    | 'real'
    | 'numerico'
    | 'caracter'
    | 'cadena'
    | 'logico'
    | 'desconocido';

/**
 * Infiere el tipo de una expresión ya tokenizada. Los nombres de variables
 * que todavía no tienen tipo se conservan como desconocidos para validarlos
 * en ejecución cuando sea posible.
 */
export function inferirTipoExpresion(
    toks: Token[],
    tipos: ReadonlyMap<string, string>
): TipoAnalizado {
    return new AnalizadorTipos(toks, tipos).analizar();
}

export function esTipoAsignable(
    destino: string,
    origen: TipoAnalizado
): boolean {
    if (origen === 'desconocido') return true;
    if (destino === 'entero') return origen === 'entero';
    if (destino === 'real' || destino === 'numerico') {
        return esTipoNumerico(origen);
    }
    if (destino === 'caracter' || destino === 'cadena') {
        return origen === 'caracter' || origen === 'cadena';
    }
    return destino === origen;
}

class AnalizadorTipos {
    private pos = 0;

    constructor(
        private readonly toks: Token[],
        private readonly tipos: ReadonlyMap<string, string>
    ) {}

    analizar(): TipoAnalizado {
        const tipo = this.logicaO();
        return this.pos === this.toks.length ? tipo : 'desconocido';
    }

    private logicaO(): TipoAnalizado {
        let tipo = this.logicaY();
        while (this.esPalabra('o')) {
            this.pos++;
            const derecho = this.logicaY();
            this.validarLogicos(tipo, derecho, 'O');
            tipo = 'logico';
        }
        return tipo;
    }

    private logicaY(): TipoAnalizado {
        let tipo = this.comparacion();
        while (this.esPalabra('y')) {
            this.pos++;
            const derecho = this.comparacion();
            this.validarLogicos(tipo, derecho, 'Y');
            tipo = 'logico';
        }
        return tipo;
    }

    private comparacion(): TipoAnalizado {
        let tipo = this.suma();
        while (
            this.actual()?.tipo === 'punt' &&
            ['<', '>', '<=', '>=', '<>', '=', '=='].includes(
                this.actual()?.val ?? ''
            )
        ) {
            const operador = this.actual()?.val ?? '';
            this.pos++;
            const derecho = this.suma();
            this.validarComparables(tipo, derecho, operador);
            tipo = 'logico';
        }
        return tipo;
    }

    private suma(): TipoAnalizado {
        let tipo = this.termino();
        while (
            this.actual()?.tipo === 'punt' &&
            ['+', '-'].includes(this.actual()?.val ?? '')
        ) {
            const operador = this.actual()?.val ?? '';
            this.pos++;
            const derecho = this.termino();
            if (
                operador === '+' &&
                esTipoTexto(tipo) &&
                esTipoTexto(derecho)
            ) {
                tipo = 'cadena';
                continue;
            }
            this.validarNumericos(tipo, derecho, operador);
            tipo = combinarTiposNumericos(tipo, derecho);
        }
        return tipo;
    }

    private termino(): TipoAnalizado {
        let tipo = this.potencia();
        while (this.actual()) {
            const token = this.actual();
            const palabra = token?.tipo === 'word' ? normVar(token.val) : '';
            const operador =
                token?.tipo === 'punt' &&
                ['*', '/', '%'].includes(token.val)
                    ? token.val
                    : palabra === 'mod' || palabra === 'div'
                      ? palabra
                      : '';
            if (!operador) break;
            this.pos++;
            const derecho = this.potencia();
            this.validarNumericos(tipo, derecho, operador.toUpperCase());
            if (operador === '/') {
                tipo = 'real';
            } else if (operador === 'div') {
                tipo = 'entero';
            } else {
                tipo = combinarTiposNumericos(tipo, derecho);
            }
        }
        return tipo;
    }

    private potencia(): TipoAnalizado {
        let tipo = this.unario();
        if (this.actual()?.val === '^') {
            this.pos++;
            const derecho = this.potencia();
            this.validarNumericos(tipo, derecho, '^');
            tipo = 'real';
        }
        return tipo;
    }

    private unario(): TipoAnalizado {
        const token = this.actual();
        if (token?.tipo === 'word' && normVar(token.val) === 'no') {
            this.pos++;
            const tipo = this.unario();
            this.validarLogicos(tipo, 'logico', 'NO');
            return 'logico';
        }
        if (token?.tipo === 'punt' && (token.val === '-' || token.val === '+')) {
            this.pos++;
            const tipo = this.unario();
            this.validarNumericos(tipo, 'entero', token.val);
            return tipo;
        }
        return this.primario();
    }

    private primario(): TipoAnalizado {
        const token = this.actual();
        if (!token) return 'desconocido';

        if (token.tipo === 'num') {
            this.pos++;
            return token.val.includes('.') ? 'real' : 'entero';
        }
        if (token.tipo === 'str') {
            this.pos++;
            return 'cadena';
        }
        if (token.tipo === 'punt' && token.val === '(') {
            this.pos++;
            const tipo = this.logicaO();
            if (this.actual()?.val !== ')') {
                return 'desconocido';
            }
            this.pos++;
            return tipo;
        }
        if (token.tipo !== 'word') return 'desconocido';

        const nombre = normVar(token.val);
        this.pos++;
        if (nombre === 'verdadero' || nombre === 'falso') return 'logico';
        if (nombre === 'pi') return 'real';

        if (this.actual()?.val === '(') {
            this.pos++;
            const argumentos: TipoAnalizado[] = [];
            while (this.actual() && this.actual()?.val !== ')') {
                argumentos.push(this.logicaO());
                if (this.actual()?.val === ',') {
                    this.pos++;
                } else if (this.actual()?.val !== ')') {
                    return 'desconocido';
                }
            }
            if (this.actual()?.val !== ')') return 'desconocido';
            this.pos++;
            return this.tipoFuncion(nombre, argumentos);
        }

        if (this.actual()?.val === '[') {
            this.pos++;
            while (this.actual() && this.actual()?.val !== ']') {
                this.logicaO();
                if (this.actual()?.val === ',') {
                    this.pos++;
                } else if (this.actual()?.val !== ']') {
                    return 'desconocido';
                }
            }
            if (this.actual()?.val !== ']') return 'desconocido';
            this.pos++;
        }
        return tipoConocido(this.tipos.get(nombre));
    }

    private tipoFuncion(
        nombre: string,
        argumentos: TipoAnalizado[]
    ): TipoAnalizado {
        if (['raiz', 'rc', 'potencia', 'sen', 'cos', 'tan', 'log', 'exp'].includes(nombre)) {
            for (const tipo of argumentos) {
                this.validarNumericos(tipo, 'entero', nombre);
            }
            return 'real';
        }
        if (nombre === 'abs') {
            const tipo = argumentos[0] ?? 'desconocido';
            this.validarNumericos(tipo, 'entero', nombre);
            return tipo;
        }
        if (['azar', 'aleatorio', 'redondear', 'truncar', 'buscar', 'longitud'].includes(nombre)) {
            return 'entero';
        }
        if (nombre === 'esnumero') return 'logico';
        if (
            [
                'mayusculas',
                'minusculas',
                'concatenar',
                'subcadena',
                'convertiratexto',
                'recortar',
                'remplazar',
                'reemplazar',
            ].includes(nombre)
        ) {
            return 'cadena';
        }
        if (nombre === 'convertiranumero') return 'real';
        return 'desconocido';
    }

    private validarNumericos(
        izquierdo: TipoAnalizado,
        derecho: TipoAnalizado,
        operador: string
    ): void {
        if (izquierdo === 'desconocido' || derecho === 'desconocido') return;
        if (
            !esTipoNumerico(izquierdo) ||
            !esTipoNumerico(derecho)
        ) {
            throw new Error(
                `el operador '${operador}' requiere valores numéricos; recibió ${nombreTipo(izquierdo)} y ${nombreTipo(derecho)}.`
            );
        }
    }

    private validarLogicos(
        izquierdo: TipoAnalizado,
        derecho: TipoAnalizado,
        operador: string
    ): void {
        if (izquierdo === 'desconocido' || derecho === 'desconocido') return;
        if (
            izquierdo !== 'logico' ||
            derecho !== 'logico'
        ) {
            throw new Error(
                `el operador '${operador}' requiere valores Logicos; recibió ${nombreTipo(izquierdo)} y ${nombreTipo(derecho)}.`
            );
        }
    }

    private validarComparables(
        izquierdo: TipoAnalizado,
        derecho: TipoAnalizado,
        operador: string
    ): void {
        if (izquierdo === 'desconocido' || derecho === 'desconocido') return;
        if (
            (esTipoNumerico(izquierdo) && esTipoNumerico(derecho)) ||
            (esTipoTexto(izquierdo) && esTipoTexto(derecho)) ||
            (izquierdo === 'logico' &&
                derecho === 'logico' &&
                ['=', '==', '<>'].includes(operador))
        ) {
            return;
        }
        throw new Error(
            `no se pueden comparar valores ${nombreTipo(izquierdo)} y ${nombreTipo(derecho)}.`
        );
    }

    private actual(): Token | undefined {
        return this.toks[this.pos];
    }

    private esPalabra(palabra: string): boolean {
        const token = this.actual();
        return (
            token?.tipo === 'word' && normVar(token.val) === palabra
        );
    }
}

function tipoConocido(tipo?: string): TipoAnalizado {
    if (
        tipo === 'entero' ||
        tipo === 'real' ||
        tipo === 'numerico' ||
        tipo === 'caracter' ||
        tipo === 'cadena' ||
        tipo === 'logico'
    ) {
        return tipo;
    }
    return 'desconocido';
}

function esTipoNumerico(tipo: TipoAnalizado): boolean {
    return tipo === 'entero' || tipo === 'real' || tipo === 'numerico';
}

function esTipoTexto(tipo: TipoAnalizado): boolean {
    return tipo === 'caracter' || tipo === 'cadena';
}

function combinarTiposNumericos(
    izquierdo: TipoAnalizado,
    derecho: TipoAnalizado
): TipoAnalizado {
    if (
        izquierdo === 'desconocido' ||
        derecho === 'desconocido' ||
        !esTipoNumerico(izquierdo) ||
        !esTipoNumerico(derecho)
    ) {
        return 'desconocido';
    }
    if (izquierdo === 'numerico' || derecho === 'numerico') return 'numerico';
    if (izquierdo === 'real' || derecho === 'real') return 'real';
    return 'entero';
}

function nombreTipo(tipo: TipoAnalizado): string {
    const nombres: Record<TipoAnalizado, string> = {
        entero: 'Entero',
        real: 'Real',
        numerico: 'Numerico',
        caracter: 'Caracter',
        cadena: 'Cadena',
        logico: 'Logico',
        desconocido: 'desconocido',
    };
    return nombres[tipo];
}

/** Tipos de datos válidos en PSeInt para 'Definir ... Como ...'. */
export const TIPOS_PSEINT = new Set([
    'entero',
    'real',
    'caracter',
    'cadena',
    'logico',
    'numerico',
]);
