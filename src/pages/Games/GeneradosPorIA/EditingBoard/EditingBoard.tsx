import React, {
    useState,
    useRef,
    useContext,
    useEffect,
    useCallback,
} from 'react';
import {
    useLocation,
    useNavigate,
    useParams,
    useSearchParams,
} from 'react-router-dom';
import Swal from 'sweetalert2';
import { TokenContext } from '../../../../Context/TokenContext';
import { UsuarioContext } from '../../../../Context/UsuarioContext';
import { completarJuego } from '../../../../api/ejerciciosIA/ejercicios';
import { verificarPseudocodigo } from '../../../../api/ejerciciosIA/verificarPseudocodigo';
import {
    ERROR_CANCELADO,
    ejecutarPseudocodigo,
    esCanceladoPorUsuario,
    type EstadoEjecucion,
} from '../compilador';
import PanelVariablesEjecucion, {
    construirHtmlVariablesEnModal,
} from './PanelVariablesEjecucion';
import {
    obtenerJuegoIAPorId,
    guardarEstadoTablero,
    reiniciarEstadoTableroApi,
    obtenerCuotaRevisionIA,
    type CuotaRevisionIA,
} from '../../../../api/ejerciciosIA/ejercicioIAapi';
import {
    abrirEjercicioGrupo,
    completarEjercicioGrupo,
    guardarEstadoEjercicioGrupo,
    listarSolucionesEjercicio,
    listarSolucionesEjercicioAdmin,
    listarEjerciciosGrupoAdmin,
    listarEjerciciosGrupoProfesor,
} from '../../../../api/gruposApi';
import { obtenerMensajeError } from '../../../../api/http';
import '../app.css';
import CasosPruebaPanel from '../../../Grupos/CasosPruebaPanel';
import type {
    CasoPruebaGrupo,
    ResultadoCasoPrueba,
} from '../../../../types/dominio';

interface LocationState {
    juegoId?: number;
    juegoDescripcion?: string;
    rutaVolver?: string;
}

/** Información del ejercicio de grupo para la franja de estado. */
interface InfoEjercicioGrupo {
    fechaLimite: string | null;
    vencido: boolean;
    completado: boolean;
    puntos: number;
    calificado: boolean;
    puntosProfesor: number | null;
    comentario: string | null;
    casosPrueba?: CasoPruebaGrupo[];
    estudiante?: string;
}

const DEFAULT_INSTRUCCIONES = 'Diseña un programa ';

const DEFAULT_CODE = `Algoritmo Inicio
   
FinAlgoritmo`;

const obtenerCodigoPlantilla = (textoEnunciado: string) => {
    if (
        textoEnunciado === DEFAULT_INSTRUCCIONES ||
        (textoEnunciado.includes('dos n') && textoEnunciado.includes('sume'))
    ) {
        return DEFAULT_CODE;
    }
    return `Algoritmo SolucionIA
    // 1. Definir variables (Ej: Definir x Como Real)
    
    // 2. Leer entrada (Ej: Leer x)
    
    // 3. Operar (Ej: y <- x * 2)
    
    // 4. Mostrar resultado (Ej: Escribir y)
FinAlgoritmo`;
};

const EditingBoard: React.FC = () => {
    const location = useLocation();
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const { claveAcceso } = useContext(TokenContext);
    const { usuario } = useContext(UsuarioContext);

    const locationState = location.state as LocationState | null;
    const queryId = searchParams.get('id');
    const juegoId =
        locationState?.juegoId ?? (queryId ? Number(queryId) : undefined);

    // ── Modo grupo: ejercicio de grupo cargado desde la BD del módulo ──
    const routeParams = useParams<{ id?: string; ejercicioId?: string }>();
    const esModoGrupo = Boolean(routeParams.ejercicioId);
    const grupoId = routeParams.id ?? null;
    const ejercicioId = routeParams.ejercicioId ?? null;
    const revisarEstudianteId = searchParams.get('revisarEstudiante')
        ? Number(searchParams.get('revisarEstudiante'))
        : null;
    const esRevision = esModoGrupo && revisarEstudianteId !== null;
    const rutaVolverDetalle =
        esRevision &&
        grupoId &&
        (locationState?.rutaVolver?.startsWith(
            `/grupos/${grupoId}/reporte/estudiantes/`,
        ) ||
            locationState?.rutaVolver?.startsWith(
                `/grupos/${grupoId}/reporte/ejercicios/`,
            ))
            ? locationState.rutaVolver
            : null;
    const [infoGrupo, setInfoGrupo] = useState<InfoEjercicioGrupo | null>(
        null
    );
    const [resultadoCasosPrueba, setResultadoCasosPrueba] =
        useState<ResultadoCasoPrueba[] | null>(null);
    const actualizarResultadoCasosPrueba = useCallback(
        (resultado: ResultadoCasoPrueba[] | null) =>
            setResultadoCasosPrueba(resultado),
        [],
    );
    const [entregando, setEntregando] = useState(false);
    const [enunciadoVisible, setEnunciadoVisible] = useState(true);
    // Solo lectura: revisión del profesor o ejercicio vencido.
    const soloLectura =
        esModoGrupo && (esRevision || infoGrupo?.vencido === true);
    const rutaVolver =
        esRevision && grupoId && ejercicioId
            ? rutaVolverDetalle ??
              (usuario?.rol === 'admin'
                  ? `/grupos/${grupoId}/reporte/ejercicios/${ejercicioId}`
                  : `/profesor/grupos/${grupoId}/ejercicios/${ejercicioId}/revisar?tipo=pseudocodigo`)
            : esModoGrupo && grupoId
              ? `/grupos/${grupoId}`
              : '/ejercicios-ia';

    const [enunciado, setEnunciado] = useState<string>(
        locationState?.juegoDescripcion || DEFAULT_INSTRUCCIONES
    );

    // Código inicial: según el enunciado cargamos la plantilla adecuada
    const [code, setCode] = useState<string>(() => {
        const initialEnunciado =
            locationState?.juegoDescripcion || DEFAULT_INSTRUCCIONES;
        return obtenerCodigoPlantilla(initialEnunciado);
    });

    const [estadoGuardado, setEstadoGuardado] = useState<
        'guardado' | 'guardando' | 'sin_guardar'
    >('guardado');
    const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Cargar progreso previo guardado al montar el componente
    useEffect(() => {
        if (!juegoId || !claveAcceso || esModoGrupo) return;

        let activo = true;

        const cargarProgreso = async () => {
            const juego = await obtenerJuegoIAPorId(claveAcceso, juegoId);
            if (!activo || !juego) return;

            if (juego.descripcion) {
                setEnunciado(juego.descripcion);
            }

            if (juego.estado_tablero) {
                try {
                    const parsed = JSON.parse(juego.estado_tablero);
                    if (parsed && typeof parsed.code === 'string') {
                        setCode(parsed.code);
                        setEstadoGuardado('guardado');
                        return;
                    }
                } catch {
                    // ignorar si no era JSON
                }

                if (
                    typeof juego.estado_tablero === 'string' &&
                    juego.estado_tablero.trim()
                ) {
                    setCode(juego.estado_tablero);
                    setEstadoGuardado('guardado');
                }
            }
        };

        void cargarProgreso();

        return () => {
            activo = false;
        };
    }, [juegoId, claveAcceso, esModoGrupo]);

    // Carga del ejercicio de grupo (estudiante o revisión del profesor)
    useEffect(() => {
        if (!esModoGrupo || !claveAcceso || !grupoId || !ejercicioId) return;

        let activo = true;

        const aplicarEstado = (estadoTablero: string | null) => {
            if (!estadoTablero) return;
            try {
                const parsed = JSON.parse(estadoTablero);
                if (parsed && typeof parsed.code === 'string') {
                    setCode(parsed.code);
                    setEstadoGuardado('guardado');
                    return;
                }
            } catch {
                // no era JSON: puede ser código plano
            }
            if (estadoTablero.trim()) {
                setCode(estadoTablero);
                setEstadoGuardado('guardado');
            }
        };

        const cargarGrupo = async () => {
            try {
                if (esRevision && revisarEstudianteId !== null) {
                    const [soluciones, ejercicios] = await Promise.all([
                        usuario?.rol === 'admin'
                            ? listarSolucionesEjercicioAdmin(
                                  claveAcceso,
                                  grupoId,
                                  ejercicioId,
                              )
                            : listarSolucionesEjercicio(
                                  claveAcceso,
                                  ejercicioId,
                              ),
                        usuario?.rol === 'admin'
                            ? listarEjerciciosGrupoAdmin(claveAcceso, grupoId)
                            : listarEjerciciosGrupoProfesor(
                                  claveAcceso,
                                  grupoId,
                              ),
                    ]);
                    const entrega = soluciones.find(
                        (s) => s.usuario_id === revisarEstudianteId
                    );
                    if (!activo) return;
                    if (!entrega) {
                        await Swal.fire({
                            icon: 'warning',
                            title: 'Sin entrega',
                            text: 'Ese estudiante todavía no abrió este ejercicio.',
                        });
                        navigate(`/grupos/${grupoId}`);
                        return;
                    }
                    const ejercicio = ejercicios.find(
                        (item) => item.id === Number(ejercicioId),
                    );
                    setInfoGrupo({
                        fechaLimite: ejercicio?.fecha_limite ?? null,
                        vencido: false,
                        completado: entrega.completado,
                        puntos: entrega.puntos,
                        calificado: entrega.calificado,
                        puntosProfesor: entrega.puntos_profesor,
                        comentario: entrega.comentario_profesor,
                        casosPrueba: ejercicio?.casos_prueba ?? [],
                        estudiante: entrega.estudiante.username,
                    });
                    if (ejercicio?.enunciado) {
                        setEnunciado(ejercicio.enunciado);
                    }
                    aplicarEstado(entrega.estado_tablero);
                } else {
                    // Estudiante: abre su propia entrega
                    const abierto = await abrirEjercicioGrupo(
                        claveAcceso,
                        grupoId,
                        ejercicioId
                    );
                    if (!activo) return;
                    setInfoGrupo({
                        fechaLimite: abierto.ejercicio.fecha_limite,
                        vencido: abierto.vencido,
                        completado: abierto.entrega.completado,
                        puntos: abierto.entrega.puntos,
                        calificado: abierto.entrega.calificado,
                        puntosProfesor: abierto.entrega.puntos_profesor,
                        comentario: abierto.entrega.comentario_profesor,
                        casosPrueba: abierto.ejercicio.casos_prueba ?? [],
                    });
                    if (abierto.ejercicio.enunciado) {
                        setEnunciado(abierto.ejercicio.enunciado);
                    }
                    aplicarEstado(abierto.entrega.estado_tablero);
                }
            } catch (error) {
                if (!activo) return;
                const mensaje = obtenerMensajeError(
                    error,
                    'No se pudo cargar el ejercicio'
                );
                await Swal.fire({
                    icon: 'error',
                    title: 'Error',
                    text: mensaje,
                });
                navigate(`/grupos/${grupoId}`);
            }
        };

        void cargarGrupo();

        return () => {
            activo = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [esModoGrupo, claveAcceso, grupoId, ejercicioId, esRevision, revisarEstudianteId, usuario?.rol]);

    // Funcion de guardado en la base de datos
    const guardarProgresoEnBD = useCallback(
        async (codigoAGuardar: string, mostrarToast = false) => {
            if (!claveAcceso) return;
            if (esModoGrupo) {
                if (!grupoId || !ejercicioId || soloLectura) return;
            } else if (!juegoId) {
                return;
            }

            setEstadoGuardado('guardando');

            try {
                if (esModoGrupo && grupoId && ejercicioId) {
                    await guardarEstadoEjercicioGrupo(
                        claveAcceso,
                        grupoId,
                        ejercicioId,
                        JSON.stringify({ code: codigoAGuardar })
                    );
                } else if (juegoId) {
                    await guardarEstadoTablero(claveAcceso, juegoId, {
                        code: codigoAGuardar,
                    });

                    try {
                        localStorage.setItem(
                            `editing_draft_${juegoId}`,
                            codigoAGuardar
                        );
                    } catch {
                        // ignorar li­mites de storage
                    }
                }
                setEstadoGuardado('guardado');

                if (mostrarToast) {
                    Swal.fire({
                        toast: true,
                        position: 'top-end',
                        icon: 'success',
                        title: 'Progreso guardado',
                        showConfirmButton: false,
                        timer: 1500,
                        timerProgressBar: true,
                    });
                }
            } catch (error) {
                console.error(
                    'Error guardando progreso de pseudocodigo:',
                    error
                );
                setEstadoGuardado('sin_guardar');
            }
        },
        [
            juegoId,
            claveAcceso,
            esModoGrupo,
            grupoId,
            ejercicioId,
            soloLectura,
        ]
    );

    const handleCodeChange = (nuevoCodigo: string) => {
        if (soloLectura) return;
        setResultadoCasosPrueba(null);
        setCode(nuevoCodigo);
        setEstadoGuardado('sin_guardar');
        // Al editar, ya no corresponde resaltar línea de ejecución
        setLineaActiva(null);

        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
        }

        debounceTimerRef.current = setTimeout(() => {
            void guardarProgresoEnBD(nuevoCodigo, false);
        }, 1500);
    };

    const handleReiniciar = async () => {
        const confirmacion = await Swal.fire({
            title: '¿Reiniciar ejercicio?',
            text: 'Se restablecerá el editor de pseudocódigo a la plantilla inicial y se limpiará la consola.',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Sí, reiniciar',
            cancelButtonText: 'Cancelar',
            confirmButtonColor: '#e11919',
        });

        if (confirmacion.isConfirmed) {
            if (debounceTimerRef.current) {
                clearTimeout(debounceTimerRef.current);
            }

            const plantilla = obtenerCodigoPlantilla(enunciado);
            setResultadoCasosPrueba(null);
            setCode(plantilla);
            setConsoleOutput([]);

            if (esModoGrupo && grupoId && ejercicioId && !soloLectura) {
                // Reiniciar en grupo = plantilla guardada en su BD
                try {
                    await guardarEstadoEjercicioGrupo(
                        claveAcceso!,
                        grupoId,
                        ejercicioId,
                        JSON.stringify({ code: plantilla })
                    );
                } catch (error) {
                    console.error('Error reiniciando entrega:', error);
                }
            } else if (juegoId && claveAcceso) {
                try {
                    localStorage.removeItem(`editing_draft_${juegoId}`);
                } catch {
                    // ignorar
                }

                await reiniciarEstadoTableroApi(claveAcceso, juegoId);
            }

            setEstadoGuardado('guardado');

            Swal.fire({
                title: 'Código reiniciado',
                text: 'El editor ha vuelto a su plantilla inicial.',
                icon: 'success',
                timer: 1500,
                showConfirmButton: false,
            });
        }
    };

    useEffect(() => {
        return () => {
            if (debounceTimerRef.current) {
                clearTimeout(debounceTimerRef.current);
            }
        };
    }, []);

    const [consoleOutput, setConsoleOutput] = useState<string[]>([]);
    const [isVerifying, setIsVerifying] = useState<boolean>(false);
    const [cuotaRevision, setCuotaRevision] =
        useState<CuotaRevisionIA | null>(null);
    const [isRunning, setIsRunning] = useState<boolean>(false);
    const [counterRate, setCounterRate] = useState<number>(1);

    const actualizarCuotaRevision = useCallback(async () => {
        if (!juegoId || !claveAcceso) return;

        try {
            setCuotaRevision(
                await obtenerCuotaRevisionIA(claveAcceso, juegoId)
            );
        } catch (error) {
            console.error('Error al actualizar intentos de revisión:', error);
        }
    }, [juegoId, claveAcceso]);

    useEffect(() => {
        if (esModoGrupo || !juegoId || !claveAcceso) {
            setCuotaRevision(null);
            return;
        }

        setCuotaRevision(null);
        let activo = true;
        void obtenerCuotaRevisionIA(claveAcceso, juegoId)
            .then((cuota) => {
                if (activo) setCuotaRevision(cuota);
            })
            .catch((error) => {
                console.error('Error al consultar intentos de revisión:', error);
            });

        return () => {
            activo = false;
        };
    }, [juegoId, claveAcceso, esModoGrupo]);

    const limiteRevisionAlcanzado = cuotaRevision?.restantes === 0;

    // Modo debug: variables declaradas y su evolución por paso
    const [estadoVariables, setEstadoVariables] =
        useState<EstadoEjecucion | null>(null);
    const [historialVariables, setHistorialVariables] = useState<
        EstadoEjecucion[]
    >([]);
    // Copia accesible dentro de pedirEntrada (evita closures viejas de React)
    const estadoVariablesRef = useRef<EstadoEjecucion | null>(null);
    const historialVariablesRef = useRef<EstadoEjecucion[]>([]);

    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const lineNumbersRef = useRef<HTMLDivElement>(null);

    // Modo película: línea de pseudocódigo activa en la vista actual
    const [lineaActiva, setLineaActiva] = useState<number | null>(null);
    const [scrollTopEditor, setScrollTopEditor] = useState(0);

    // Guia Rapida como modal (boton en la toolbar)
    const [guiaAbierta, setGuiaAbierta] = useState<boolean>(false);

    // Cerrar el modal de Guia Rapida con la tecla Escape
    useEffect(() => {
        if (!guiaAbierta) return;
        const manejarTecla = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setGuiaAbierta(false);
        };
        window.addEventListener('keydown', manejarTecla);
        return () => window.removeEventListener('keydown', manejarTecla);
    }, [guiaAbierta]);

    // Sincronizar scroll entre textarea y numeros de linea
    const handleScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
        if (lineNumbersRef.current) {
            lineNumbersRef.current.scrollTop = e.currentTarget.scrollTop;
        }
        setScrollTopEditor(e.currentTarget.scrollTop);
    };

    // Interceptar teclado para Tab y Enter
    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        const textarea = e.currentTarget;
        const { selectionStart, selectionEnd, value } = textarea;

        // Tab -> 4 espacios
        if (e.key === 'Tab') {
            e.preventDefault();
            const tabSpaces = '    ';
            const newValue =
                value.substring(0, selectionStart) +
                tabSpaces +
                value.substring(selectionEnd);
            handleCodeChange(newValue);

            setTimeout(() => {
                textarea.selectionStart = textarea.selectionEnd =
                    selectionStart + tabSpaces.length;
            }, 0);
        }

        // Enter -> Auto-indentacion
        if (e.key === 'Enter') {
            e.preventDefault();
            const linesBeforeCursor = value
                .substring(0, selectionStart)
                .split('\n');
            const currentLine = linesBeforeCursor[linesBeforeCursor.length - 1];

            // Buscar espacios iniciales de la li­nea actual
            const match = currentLine.match(/^(\s*)/);
            const leadingWhitespace = match ? match[0] : '';

            const newValue =
                value.substring(0, selectionStart) +
                '\n' +
                leadingWhitespace +
                value.substring(selectionEnd);
            handleCodeChange(newValue);

            setTimeout(() => {
                textarea.selectionStart = textarea.selectionEnd =
                    selectionStart + 1 + leadingWhitespace.length;
            }, 0);
        }
    };

    // Ejecutar el pseudocodigo localmente (transpilado a JavaScript)
    const handleEjecutar = async () => {
        if (!code.trim()) {
            Swal.fire({
                title: 'Codigo vaci­o',
                text: 'Por favor, escribe tu pseudocodigo antes de ejecutar.',
                icon: 'warning',
                confirmButtonText: 'Entendido',
                confirmButtonColor: '#FF7C02',
            });
            return;
        }

        setIsRunning(true);
        const consolaBuffer: string[] = [
            '[Sistema] Iniciando ejecucion del pseudocodigo...',
        ];
        setConsoleOutput([...consolaBuffer]);
        setEstadoVariables(null);
        setHistorialVariables([]);
        setLineaActiva(null);
        estadoVariablesRef.current = null;
        historialVariablesRef.current = [];

        let rafId: number | null = null;
        let dirtyEstado = false;
        let dirtyConsola = false;

        const flushUI = () => {
            if (rafId !== null) {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
            if (dirtyEstado) {
                dirtyEstado = false;
                setEstadoVariables(estadoVariablesRef.current);
                setHistorialVariables([...historialVariablesRef.current]);
            }
            if (dirtyConsola) {
                dirtyConsola = false;
                setConsoleOutput([...consolaBuffer]);
            }
        };

        const programarFlush = () => {
            if (rafId !== null) return;
            rafId = requestAnimationFrame(() => {
                rafId = null;
                flushUI();
            });
        };

        try {
            const result = await ejecutarPseudocodigo(code, {
                imprimir: (texto) => {
                    consolaBuffer.push(texto);
                    dirtyConsola = true;
                    programarFlush();
                },
                onEstado: (estado) => {
                    estadoVariablesRef.current = estado;
                    historialVariablesRef.current.push(estado);
                    if (historialVariablesRef.current.length > 1000) {
                        historialVariablesRef.current.shift();
                    }
                    dirtyEstado = true;
                    programarFlush();
                },
                pedirEntrada: async (nombre, _tipo, mensajePrevio) => {
                    flushUI();
                    const aviso = mensajePrevio
                        ? `<div style="text-align:left;color:#555;line-height:1.5;font-weight:bold;margin-bottom:8px;">${mensajePrevio}</div>`
                        : '';
                    const fichaVariables = construirHtmlVariablesEnModal(
                        estadoVariablesRef.current,
                        nombre,
                    );
                    const { value, isConfirmed } = await Swal.fire({
                        title: 'Entrada requerida (Leer)',
                        html: `${aviso}<div style="text-align:left;color:#333;line-height:1.5;">El algoritmo necesita el valor de <strong>${nombre}</strong>.</div>${fichaVariables}`,
                        input: 'text',
                        inputPlaceholder: `Escribe un valor para ${nombre}...`,
                        showCancelButton: true,
                        confirmButtonText: 'Enviar',
                        cancelButtonText: 'Cancelar',
                        confirmButtonColor: '#FF7C02',
                        customClass: {
                            title: 'titulo-celular',
                            confirmButton: 'btn-semitransparente',
                            icon: 'icono-celular',
                        },
                        width: '80%',
                    });

                    if (!isConfirmed) {
                        // Cancelar detiene TODA la ejecución, no solo esta iteración
                        consolaBuffer.push(
                            `> ${nombre} = (cancelado)`,
                            '[Sistema] Ejecucion cancelada por el usuario.',
                        );
                        setConsoleOutput([...consolaBuffer]);
                        throw new Error(ERROR_CANCELADO);
                    }
                    const valor = value ?? '';
                    consolaBuffer.push(`> ${nombre} = ${valor}`);
                    setConsoleOutput([...consolaBuffer]);
                    return String(valor);
                },
            });

            flushUI();
            setIsRunning(false);

            if (result.error) {
                if (esCanceladoPorUsuario(result.error)) {
                    return;
                }
                const esAdvertenciaTipos = result.error.startsWith(
                    'Advertencia de tipos'
                );
                setConsoleOutput((prev) => [
                    ...prev,
                    '[Sistema] Ejecucion finalizada.',
                    `${esAdvertenciaTipos ? '[Advertencia]' : '[Error]'} ${result.error}`,
                ]);
                Swal.fire({
                    title: esAdvertenciaTipos
                        ? 'Advertencia de tipos'
                        : 'Error en la ejecucion',
                    text: result.error,
                    icon: esAdvertenciaTipos ? 'warning' : 'error',
                    confirmButtonText: 'Cerrar',
                    confirmButtonColor: '#FF7C02',
                });
                return;
            }

            setConsoleOutput((prev) => [
                ...prev,
                '[Sistema] Ejecucion finalizada.',
            ]);
        } catch (err) {
            setIsRunning(false);
            if (esCanceladoPorUsuario(err)) {
                setConsoleOutput((prev) => [
                    ...prev,
                    '[Sistema] Ejecucion cancelada por el usuario.',
                ]);
                return;
            }
            setConsoleOutput((prev) => [
                ...prev,
                `[Error] ${err instanceof Error ? err.message : String(err)}`,
            ]);
            Swal.fire({
                title: 'Error inesperado',
                text: err instanceof Error ? err.message : String(err),
                icon: 'error',
                confirmButtonText: 'Cerrar',
                confirmButtonColor: '#FF7C02',
            });
        }
    };

    /** Entrega el ejercicio de grupo (puntos solo la primera vez). */
    const handleEntregarGrupo = async () => {
        if (!claveAcceso || !grupoId || !ejercicioId) return;

        // Cierra cualquier autoguardado pendiente antes de entregar
        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
            debounceTimerRef.current = null;
        }
        await guardarProgresoEnBD(code, false);

        const confirmar = await Swal.fire({
            title: '¿Entregar ejercicio?',
            text: 'Se marcará como completado y tu profesor podrá revisarlo. Los puntos solo se otorgan la primera vez.',
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Entregar',
            cancelButtonText: 'Cancelar',
            confirmButtonColor: '#FF7C02',
        });
        if (!confirmar.isConfirmed) return;

        setEntregando(true);
        try {
            const resultado = await completarEjercicioGrupo(
                claveAcceso,
                grupoId,
                ejercicioId,
                code,
                resultadoCasosPrueba,
            );
            setInfoGrupo((prev) =>
                prev
                    ? {
                          ...prev,
                          completado: true,
                          puntos: resultado.puntos,
                      }
                    : prev
            );
            await Swal.fire({
                icon: 'success',
                title:
                    resultado.puntosGanados > 0
                        ? `Ejercicio entregado (+${resultado.puntosGanados} pts)`
                        : 'Ejercicio entregado',
                timer: 1800,
                showConfirmButton: false,
            });
            navigate(`/grupos/${grupoId}`);
        } catch (error) {
            const mensaje = obtenerMensajeError(
                error,
                'No se pudo entregar el ejercicio'
            );
            await Swal.fire({ icon: 'error', title: 'Error', text: mensaje });
        } finally {
            setEntregando(false);
        }
    };

    // Validar con Inteligencia Artificial
    const handleVerificarIA = async () => {
        if (esModoGrupo) return; // el pseudocódigo de grupo NO se verifica con IA
        if (!juegoId || !claveAcceso) {
            await Swal.fire({
                title: 'No se pudo identificar el ejercicio',
                text: 'Abre un ejercicio guardado para poder verificarlo.',
                icon: 'warning',
                confirmButtonText: 'Entendido',
            });
            return;
        }
        if (limiteRevisionAlcanzado) {
            await Swal.fire({
                title: 'Límite diario alcanzado',
                text: 'Ya utilizaste los 5 intentos de revisión de este ejercicio por hoy.',
                icon: 'info',
                confirmButtonText: 'Entendido',
            });
            return;
        }
        if (!code.trim()) {
            Swal.fire({
                title: 'Codigo vaci­o',
                text: 'Por favor, escribe tu pseudocodigo antes de verificar.',
                icon: 'warning',
                confirmButtonText: 'Entendido',
                confirmButtonColor: '#FF7C02',
            });
            return;
        }

        setIsVerifying(true);
        Swal.fire({
            title: 'Verificando pseudocodigo...',
            html: 'Por favor espera mientras la IA analiza la logica de tu solucion.',
            icon: 'info',
            iconColor: '#FF7C02',
            allowOutsideClick: false,
            allowEscapeKey: false,
            didOpen: () => {
                Swal.showLoading();
            },
        });

        try {
            const resultado = await verificarPseudocodigo(
                code,
                juegoId,
                claveAcceso
            );
            await actualizarCuotaRevision();
            setIsVerifying(false);

            const esValido =
                !resultado.toLowerCase().includes('incorrecto') &&
                !resultado.toLowerCase().includes('error') &&
                resultado.toLowerCase().includes('correcto');

            const swalResult = await Swal.fire({
                title: esValido
                    ? '✓ Pseudocodigo Correcto'
                    : '✗ Solucion Incorrecta',
                html: `<div style="text-align: left; color: #333; line-height: 1.6;">${resultado}</div>`,
                icon: esValido ? 'success' : 'error',
                iconColor: esValido ? 'green' : '#e74c3c',
                confirmButtonText: esValido ? 'Excelente' : 'Reintentar',
                customClass: {
                    title: 'titulo-celular',
                    confirmButton: 'btn-semitransparente',
                    icon: 'icono-celular',
                },
                width: '80%',
            });

            // Si es valido y hay juegoId, marcar como completado y guardar estado
            if (esValido && swalResult.isConfirmed) {
                if (juegoId && claveAcceso) {
                    try {
                        void guardarProgresoEnBD(code, false);
                        if (counterRate === 1) {
                            await completarJuego(claveAcceso, juegoId);
                            console.log(
                                'Juego de pseudocodigo completado en base de datos:',
                                juegoId
                            );
                        }
                    } catch (err) {
                        console.error('Error al guardar completado:', err);
                    }
                    setCounterRate((prev) => prev + 1);
                }
            }
        } catch (error) {
            setIsVerifying(false);
            await actualizarCuotaRevision();
            console.error('Error al verificar:', error);
            await Swal.fire({
                title: 'Error de verificacion',
                text: obtenerMensajeError(
                    error,
                    'No se pudo comunicar con el servidor de IA. Intente de nuevo.'
                ),
                icon: 'error',
                confirmButtonText: 'Cerrar',
            });
        }
    };

    const lines = code.split('\n');

    return (
        <div className="app">
            {/* Header / Toolbar */}
            <div
                className="toolbar"
                style={{
                    borderBottom: '1px solid var(--border)',
                    background: 'var(--toolbar-bg)',
                }}
            >
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '15px',
                    }}
                >
                    <button
                        onClick={() => navigate(rutaVolver)}
                        style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--text-h)',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            fontSize: '20px',
                            fontWeight: 'bold',
                            padding: '5px',
                        }}
                        title="Volver a Ejercicios IA"
                    >
                        ←
                    </button>
                    <h2
                        style={{
                            margin: 0,
                            fontSize: '20px',
                            color: 'var(--text-h)',
                        }}
                    >
                        Editor de Pseudocodigo
                    </h2>
                </div>
                <div
                    className="toolbar-actions"
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                    }}
                >
                    {(juegoId || esModoGrupo) && (
                        <div
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                fontSize: '13px',
                                fontWeight: '500',
                                color:
                                    estadoGuardado === 'guardando'
                                        ? '#FBBF24'
                                        : estadoGuardado === 'guardado'
                                          ? '#34D399'
                                          : '#9CA3AF',
                                marginRight: '6px',
                            }}
                        >
                            <span
                                style={{
                                    width: '8px',
                                    height: '8px',
                                    borderRadius: '50%',
                                    backgroundColor:
                                        estadoGuardado === 'guardando'
                                            ? '#FBBF24'
                                            : estadoGuardado === 'guardado'
                                              ? '#34D399'
                                              : '#9CA3AF',
                                }}
                            />
                            <span>
                                {estadoGuardado === 'guardando'
                                    ? 'Guardando...'
                                    : estadoGuardado === 'guardado'
                                      ? 'Guardado'
                                      : 'Sin guardar'}
                            </span>
                        </div>
                    )}
                    {(juegoId || (esModoGrupo && !soloLectura)) && (
                        <button
                            type="button"
                            onClick={handleReiniciar}
                            disabled={estadoGuardado === 'guardando'}
                            style={{
                                backgroundColor: 'rgba(239, 68, 68, 0.2)',
                                color: '#fca5a5',
                                border: '1px solid rgba(239, 68, 68, 0.4)',
                                padding: '10px 18px',
                                borderRadius: '8px',
                                fontSize: '14px',
                                fontWeight: '600',
                                cursor:
                                    estadoGuardado === 'guardando'
                                        ? 'not-allowed'
                                        : 'pointer',
                                transition: 'all 0.2s ease',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                            }}
                            onMouseEnter={(e) => {
                                if (estadoGuardado !== 'guardando') {
                                    e.currentTarget.style.backgroundColor =
                                        'rgba(239, 68, 68, 0.35)';
                                    e.currentTarget.style.color = '#ffffff';
                                }
                            }}
                            onMouseLeave={(e) => {
                                if (estadoGuardado !== 'guardando') {
                                    e.currentTarget.style.backgroundColor =
                                        'rgba(239, 68, 68, 0.2)';
                                    e.currentTarget.style.color = '#fca5a5';
                                }
                            }}
                            title="Restablecer código a plantilla inicial"
                        >
                            <svg
                                width="16"
                                height="16"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            >
                                <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                            </svg>
                            Reiniciar
                        </button>
                    )}
                    <button
                        className="btn"
                        onClick={handleEjecutar}
                        disabled={isRunning}
                        style={{
                            backgroundColor: '#ff9800',
                            color: 'white',
                            border: 'none',
                            padding: '10px 20px',
                            borderRadius: '8px',
                            fontWeight: 'bold',
                            cursor: 'pointer',
                            opacity: isRunning ? 0.7 : 1,
                            transition: 'transform 0.2s',
                        }}
                        onMouseEnter={(e) =>
                            !isRunning &&
                            (e.currentTarget.style.transform = 'scale(1.03)')
                        }
                        onMouseLeave={(e) =>
                            (e.currentTarget.style.transform = 'scale(1)')
                        }
                    >
                        {isRunning ? '⏳ Ejecutando...' : '▶ Ejecutar'}
                    </button>
                    {!esModoGrupo && (
                        <>
                            {cuotaRevision && (
                                <span
                                    aria-live="polite"
                                    style={{
                                        color: 'var(--text-h)',
                                        fontSize: '12px',
                                    }}
                                >
                                    Revisiones restantes:{' '}
                                    {cuotaRevision.restantes}/
                                    {cuotaRevision.limite}
                                </span>
                            )}
                            <button
                                className="btn"
                                onClick={handleVerificarIA}
                                disabled={
                                    isVerifying || limiteRevisionAlcanzado
                                }
                                style={{
                                    backgroundColor: '#22C55E',
                                    color: 'white',
                                    border: 'none',
                                    padding: '10px 20px',
                                    borderRadius: '8px',
                                    fontWeight: 'bold',
                                    cursor:
                                        isVerifying || limiteRevisionAlcanzado
                                            ? 'not-allowed'
                                            : 'pointer',
                                    opacity:
                                        isVerifying || limiteRevisionAlcanzado
                                            ? 0.7
                                            : 1,
                                    transition: 'transform 0.2s',
                                }}
                                onMouseEnter={(e) =>
                                    !isVerifying &&
                                    !limiteRevisionAlcanzado &&
                                    (e.currentTarget.style.transform =
                                        'scale(1.03)')
                                }
                                onMouseLeave={(e) =>
                                    !isVerifying &&
                                    (e.currentTarget.style.transform =
                                        'scale(1)')
                                }
                            >
                                {limiteRevisionAlcanzado
                                    ? 'Límite diario alcanzado'
                                    : isVerifying
                                      ? 'Verificando...'
                                      : '✨ Verificar con IA'}
                            </button>
                        </>
                    )}
                    <button
                        type="button"
                        className="btn"
                        onClick={() => setGuiaAbierta(true)}
                        style={{
                            backgroundColor: 'rgba(255, 124, 2, 0.15)',
                            color: '#FF7C02',
                            border: '1px solid rgba(255, 124, 2, 0.4)',
                            padding: '10px 18px',
                            borderRadius: '8px',
                            fontSize: '14px',
                            fontWeight: '600',
                            cursor: 'pointer',
                            transition: 'all 0.2s ease',
                        }}
                        onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor =
                                'rgba(255, 124, 2, 0.3)';
                        }}
                        onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor =
                                'rgba(255, 124, 2, 0.15)';
                        }}
                        title="Ver guía rápida de pseudocódigo (PseInt)"
                    >
                        💡 Guia Rapida
                    </button>
                </div>
            </div>

            {/* Layout Principal */}
            <div
                style={{
                    display: 'flex',
                    flex: 1,
                    flexDirection: 'column',
                    overflow: 'hidden',
                    minHeight: 0,
                }}
            >
                {/* Enunciado del Ejercicio */}
                <div
                    style={{
                        padding: '6px 14px',
                        margin: '5px 15px 4px 15px',
                        backgroundColor: 'rgba(217, 217, 217, 0.1)',
                        borderRadius: '8px',
                        borderLeft: '4px solid #FF7C02',
                        boxShadow: '0 2px 8px rgba(0,0,0,0.05)',
                        flexShrink: 0,
                    }}
                >
                    <div
                        style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                        }}
                    >
                        <div
                            style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                alignItems: 'center',
                                gap: '8px',
                                minWidth: 0,
                                flex: 1,
                            }}
                        >
                            <h3
                                style={{
                                    margin: 0,
                                    color: '#FF7C02',
                                    fontSize: '13px',
                                    fontWeight: 'bold',
                                }}
                            >
                                {esModoGrupo && infoGrupo ? infoGrupo.titulo : 'Enunciado del Problema'}
                            </h3>
                            <button
                                type="button"
                                aria-expanded={enunciadoVisible}
                                onClick={() =>
                                    setEnunciadoVisible(
                                        (visible) => !visible,
                                    )
                                }
                                style={{
                                    border: '1px solid rgba(255,255,255,0.2)',
                                    borderRadius: '5px',
                                    padding: '2px 7px',
                                    background: 'rgba(0,0,0,0.18)',
                                    color: '#ddd',
                                    fontSize: '11px',
                                    cursor: 'pointer',
                                }}
                            >
                                {enunciadoVisible
                                    ? 'Ocultar enunciado'
                                    : 'Ver enunciado'}
                            </button>

                            {/* Etiquetas de estado en grupo */}
                            {esModoGrupo && infoGrupo && (
                                <div
                                    style={{
                                        display: 'flex',
                                        flexWrap: 'wrap',
                                        gap: '6px',
                                        fontSize: '11px',
                                    }}
                                >
                                    <span
                                        style={{
                                            background: 'rgba(0,0,0,0.25)',
                                            borderRadius: '999px',
                                            padding: '2px 8px',
                                            color: '#ddd',
                                        }}
                                    >
                                        {infoGrupo.fechaLimite
                                            ? infoGrupo.vencido
                                                ? `⏰ Venció el ${infoGrupo.fechaLimite}`
                                                : `⏰ Fecha límite: ${infoGrupo.fechaLimite}`
                                            : 'Sin fecha límite'}
                                    </span>
                                    {infoGrupo.calificado && (
                                        <span
                                            style={{
                                                background: 'rgba(255,124,2,0.18)',
                                                borderRadius: '999px',
                                                padding: '2px 8px',
                                                color: '#FFB86C',
                                            }}
                                        >
                                            ⭐ Profesor:{' '}
                                            {infoGrupo.puntosProfesor ?? 0} pts
                                            {infoGrupo.comentario
                                                ? ` — "${infoGrupo.comentario}"`
                                                : ''}
                                        </span>
                                    )}
                                    {infoGrupo.completado &&
                                        !infoGrupo.calificado && (
                                            <span
                                                style={{
                                                    background:
                                                        'rgba(39,167,69,0.18)',
                                                    borderRadius: '999px',
                                                    padding: '2px 8px',
                                                    color: '#7DE08A',
                                                }}
                                            >
                                                ✅ Entregado (+{infoGrupo.puntos}{' '}
                                                pts)
                                            </span>
                                        )}
                                    {esRevision && (
                                        <span
                                            style={{
                                                background:
                                                    'rgba(59,130,246,0.18)',
                                                borderRadius: '999px',
                                                padding: '2px 8px',
                                                color: '#93C5FD',
                                            }}
                                        >
                                            👁 Solución de{' '}
                                            {infoGrupo.estudiante} (solo lectura)
                                        </span>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Botón entregar ejercicio */}
                        {esModoGrupo && infoGrupo && !esRevision && !infoGrupo.completado && (
                            infoGrupo.vencido ? (
                                <span
                                    style={{
                                        color: '#fca5a5',
                                        fontSize: '12px',
                                        alignSelf: 'center',
                                    }}
                                >
                                    ⏰ Vencido: no puedes entregar
                                </span>
                            ) : (
                                <button
                                    onClick={() => void handleEntregarGrupo()}
                                    disabled={entregando}
                                    style={{
                                        backgroundColor: '#FF7C02',
                                        color: 'white',
                                        border: 'none',
                                        padding: '5px 12px',
                                        borderRadius: '6px',
                                        fontWeight: 'bold',
                                        fontSize: '12px',
                                        cursor: entregando
                                            ? 'wait'
                                            : 'pointer',
                                        opacity: entregando ? 0.6 : 1,
                                        flexShrink: 0,
                                    }}
                                >
                                    {entregando
                                        ? '⏳ Entregando...'
                                        : '✅ Entregar ejercicio'}
                                </button>
                            )
                        )}
                    </div>

                    {/* Texto del enunciado */}
                    {enunciadoVisible && (
                        <p
                            style={{
                                margin: '6px 0 0',
                                color: 'var(--text-h, #ffffff)',
                                lineHeight: '1.4',
                                fontSize: '13px',
                                maxHeight: '100px',
                                overflowY: 'auto',
                                whiteSpace: 'pre-line',
                            }}
                        >
                            {enunciado || (esModoGrupo && infoGrupo ? infoGrupo.enunciado : '')}
                        </p>
                    )}
                </div>

                {/* Editor y Consola */}
                <div
                    style={{
                        display: 'flex',
                        flex: 1,
                        flexDirection: 'row',
                        gap: '15px',
                        padding: '10px 15px 15px 15px',
                        minHeight: 0,
                        overflow: 'hidden',
                    }}
                    className="main-layout-panels"
                >
                    {/* Columna Izquierda: Editor (80% del alto) + Consola de Salida debajo (20% del alto) */}
                    <div
                        style={{
                            flex: 1,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '10px',
                            minWidth: 0,
                            minHeight: 0,
                            overflow: 'hidden',
                        }}
                    >
                        {/* Editor de Pseudocódigo (80% del alto) */}
                        <div
                            style={{
                                flex: 8,
                                display: 'flex',
                                flexDirection: 'column',
                                backgroundColor: 'var(--code-bg)',
                                border: '1px solid var(--border)',
                                borderRadius: '10px',
                                overflow: 'hidden',
                                minWidth: 0,
                                minHeight: 0,
                                boxShadow: '0 4px 10px rgba(0,0,0,0.08)',
                            }}
                        >
                        {/* Editor Header */}
                        <div
                            style={{
                                padding: '8px 15px',
                                borderBottom: '1px solid var(--border)',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                backgroundColor: 'rgba(0, 0, 0, 0.02)',
                                flexShrink: 0,
                            }}
                        >
                            <span
                                style={{
                                    fontSize: '12px',
                                    fontWeight: 'bold',
                                    color: 'var(--text)',
                                }}
                            >
                                pseint_editor.psc
                            </span>
                            <span
                                style={{ fontSize: '11px', color: '#858585' }}
                            >
                                UTF-8
                            </span>
                        </div>

                        {/* Editor Body: Sidebar de numeros + Textarea contenidos */}
                        <div
                            style={{
                                display: 'flex',
                                flex: 1,
                                position: 'relative',
                                overflow: 'hidden',
                                minHeight: 0,
                            }}
                        >
                            {/* Banda resaltada de la línea en ejecución (modo película) */}
                            {lineaActiva !== null && (
                                <div
                                    aria-hidden="true"
                                    style={{
                                        position: 'absolute',
                                        left: 55,
                                        right: 0,
                                        top:
                                            12 +
                                            (lineaActiva - 1) * 24 -
                                            scrollTopEditor,
                                        height: 24,
                                        backgroundColor:
                                            'rgba(59, 130, 246, 0.13)',
                                        borderLeft:
                                            '3px solid rgba(59, 130, 246, 0.55)',
                                        pointerEvents: 'none',
                                        zIndex: 0,
                                    }}
                                />
                            )}

                            {/* Panel/Sidebar de Numeros de linea */}
                            <div
                                ref={lineNumbersRef}
                                style={{
                                    width: '55px',
                                    minWidth: '55px',
                                    backgroundColor: 'rgba(0, 0, 0, 0.04)',
                                    color: '#888',
                                    padding: '12px 0',
                                    textAlign: 'right',
                                    paddingRight: '10px',
                                    fontFamily: 'var(--mono)',
                                    fontSize: '13px',
                                    lineHeight: '24px',
                                    borderRight: '1px solid var(--border)',
                                    overflow: 'hidden',
                                    userSelect: 'none',
                                    boxSizing: 'border-box',
                                    position: 'relative',
                                    zIndex: 1,
                                }}
                            >
                                {lines.map((_, i) => (
                                    <div
                                        key={i}
                                        style={{
                                            height: '24px',
                                            lineHeight: '24px',
                                        }}
                                    >
                                        {i + 1}
                                    </div>
                                ))}
                            </div>

                            {/* Campo de Texto del Codigo */}
                            <textarea
                                ref={textareaRef}
                                value={code}
                                onChange={(e) =>
                                    handleCodeChange(e.target.value)
                                }
                                onKeyDown={handleKeyDown}
                                onScroll={handleScroll}
                                wrap="off"
                                readOnly={soloLectura}
                                style={{
                                    flex: 1,
                                    backgroundColor: 'transparent',
                                    color: 'var(--text-h)',
                                    border: 'none',
                                    outline: 'none',
                                    padding: '12px',
                                    fontFamily: 'var(--mono)',
                                    fontSize: '13px',
                                    lineHeight: '24px',
                                    resize: 'none',
                                    whiteSpace: 'pre',
                                    overflow: 'auto',
                                    boxSizing: 'border-box',
                                    position: 'relative',
                                    zIndex: 1,
                                }}
                                placeholder="// Escribe tu pseudocodigo aqui..."
                            />
                        </div>
                    </div>

                    {/* Consola de Salida debajo del Editor (20% del alto) */}
                    <div
                        style={{
                            flex: 2,
                            backgroundColor: '#1e1e1e',
                            borderRadius: '10px',
                            border: '1px solid #333',
                            display: 'flex',
                            flexDirection: 'column',
                            overflow: 'hidden',
                            boxShadow: '0 4px 10px rgba(0,0,0,0.15)',
                            minHeight: 0,
                        }}
                    >
                        <div
                            style={{
                                backgroundColor: '#2d2d2d',
                                padding: '8px 15px',
                                color: '#ccc',
                                fontSize: '13px',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                borderBottom: '1px solid #444',
                                flexShrink: 0,
                            }}
                        >
                            <span>📟 Consola de Salida</span>
                            <button
                                onClick={() => setConsoleOutput([])}
                                style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: '#888',
                                    cursor: 'pointer',
                                    fontSize: '12px',
                                }}
                            >
                                Limpiar
                            </button>
                        </div>
                        <div
                            style={{
                                flex: 1,
                                padding: '12px',
                                fontFamily: 'var(--mono)',
                                fontSize: '12px',
                                color: '#00FF00',
                                overflowY: 'auto',
                                lineHeight: '1.6',
                            }}
                        >
                            {consoleOutput.length === 0 ? (
                                <span style={{ color: '#888' }}>
                                    Haz clic en "Ejecutar" para ver la
                                    simulacion de tu codigo aqui.
                                </span>
                            ) : (
                                consoleOutput.map((log, index) => (
                                    <div
                                        key={index}
                                        style={{ whiteSpace: 'pre-wrap' }}
                                    >
                                        {log}
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </div>

                {/* Columna Derecha: Panel de variables en ejecución (Ocupa toda su columna) */}
                <div
                    style={{
                        flex: 1,
                        display: 'flex',
                        flexDirection: 'column',
                        minWidth: 0,
                        minHeight: 0,
                        overflow: 'hidden',
                    }}
                >
                    <PanelVariablesEjecucion
                        estado={estadoVariables}
                        historial={historialVariables}
                        codigoFuente={code}
                        enEjecucion={isRunning}
                        soloCondicionesPseint
                        onLineaActiva={setLineaActiva}
                    />
                </div>
                </div>
                {esModoGrupo &&
                    !esRevision &&
                    infoGrupo?.casosPrueba &&
                    infoGrupo.casosPrueba.length > 0 && (
                        <CasosPruebaPanel
                            codigo={code}
                            codigoVersion={code}
                            casosPrueba={infoGrupo.casosPrueba}
                            deshabilitado={soloLectura || entregando}
                            onResultadosChange={
                                actualizarResultadoCasosPrueba
                            }
                        />
                    )}
            </div>

            {/* Modal de Guia Rapida de Pseudocodigo (PseInt) */}
            {guiaAbierta && (
                <div
                    onClick={() => setGuiaAbierta(false)}
                    style={{
                        position: 'fixed',
                        inset: 0,
                        backgroundColor: 'rgba(0, 0, 0, 0.6)',
                        zIndex: 10000,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '20px',
                    }}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            backgroundColor: 'var(--sidebar-bg, #ffffff)',
                            border: '1px solid var(--border, #d9d9d9)',
                            borderRadius: '12px',
                            maxWidth: '520px',
                            width: '100%',
                            maxHeight: '80vh',
                            overflowY: 'auto',
                            boxShadow: '0 10px 40px rgba(0,0,0,0.3)',
                        }}
                    >
                        <div
                            style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                padding: '14px 18px',
                                borderBottom: '1px solid var(--border, #d9d9d9)',
                                position: 'sticky',
                                top: 0,
                                backgroundColor: 'var(--sidebar-bg, #ffffff)',
                                zIndex: 1,
                            }}
                        >
                            <h4
                                style={{
                                    margin: 0,
                                    color: 'var(--text-h, #333333)',
                                    fontWeight: 'bold',
                                    fontSize: '15px',
                                }}
                            >
                                💡 Guia Rapida de Pseudocodigo (PseInt)
                            </h4>
                            <button
                                onClick={() => setGuiaAbierta(false)}
                                style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: 'var(--text, #555555)',
                                    fontSize: '20px',
                                    fontWeight: 'bold',
                                    cursor: 'pointer',
                                    lineHeight: 1,
                                    padding: '4px',
                                }}
                                title="Cerrar guia"
                            >
                                ✕
                            </button>
                        </div>
                        <div
                            style={{
                                padding: '16px 18px',
                                fontSize: '13px',
                                color: 'var(--text, #555555)',
                                lineHeight: '1.5',
                            }}
                        >
                            <ul
                                style={{
                                    paddingLeft: '18px',
                                    margin: 0,
                                }}
                            >
                                <li style={{ marginBottom: '6px' }}>
                                    <strong>Estructura:</strong> Comienza con{' '}
                                    <code>Algoritmo Nombre</code> y termina con{' '}
                                    <code>FinAlgoritmo</code>.
                                </li>
                                <li style={{ marginBottom: '6px' }}>
                                    <strong>Variables:</strong>{' '}
                                    <code>Definir variable Como Real</code>.
                                </li>
                                <li style={{ marginBottom: '6px' }}>
                                    <strong>Asignacion:</strong> Usa{' '}
                                    <code>&lt;-</code> (Ej:{' '}
                                    <code>a &lt;- b + c</code>).
                                </li>
                                <li style={{ marginBottom: '6px' }}>
                                    <strong>Entrada:</strong> Usa{' '}
                                    <code>Leer variable</code>.
                                </li>
                                <li>
                                    <strong>Salida:</strong> Usa{' '}
                                    <code>Escribir "Mensaje"</code>.
                                </li>
                            </ul>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default EditingBoard;
