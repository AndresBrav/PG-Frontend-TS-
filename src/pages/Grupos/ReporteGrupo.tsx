import React, {
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
} from 'react';
import {
    Link,
    useNavigate,
    useParams,
    useSearchParams,
} from 'react-router-dom';
import AppShell from '../../components/layout/AppShell';
import PantallaCargando from '../../components/ui/PantallaCargando';
import GraficaBarrasApiladasReporte, {
    crearConteosEstado,
    GraficaPastelReporte,
    type FilaGraficaReporte,
} from '../../components/reportes/GraficaBarrasApiladasReporte';
import { esErrorDeSesion, obtenerMensajeError } from '../../api/http';
import { obtenerReporteGrupo } from '../../api/reportesApi';
import { TokenContext } from '../../Context/TokenContext';
import { UsuarioContext } from '../../Context/UsuarioContext';
import useCerrarSesion from '../../hooks/useCerrarSesion';
import type { ReporteGrupo } from '../../types/dominio';
import { formatearFechaHora, formatearNumero } from '../../utils/fechas';
import { imprimirSeccionReporte } from '../../utils/imprimirReporte';
import {
    calcularMetricasFiltradasReporte,
    clasificarEntregaReporte,
    cumpleFiltroEstadoReporte,
    cumpleFiltroFechaEjercicioReporte,
    cumpleFiltroFechaReporte,
    fechaEnRangoReporte,
    type CriterioFechaReporte,
    type FilaReporteGrupo,
    type FiltroEstadoReporte,
    type MetricasFiltradasReporte,
} from '../../utils/reporteGrupo';

type EstadoReporte = FiltroEstadoReporte;
type CriterioFecha = CriterioFechaReporte;

type EstudianteVisible = ReporteGrupo['estudiantes'][number] & {
    metricas: MetricasFiltradasReporte;
};

type EjercicioVisible = ReporteGrupo['ejercicios'][number] & {
    vencidos: number;
};

const ReporteGrupoPage = () => {
    const { id } = useParams<{ id: string }>();
    const [searchParams] = useSearchParams();
    const { claveAcceso } = useContext(TokenContext);
    const { usuario } = useContext(UsuarioContext);
    const navigate = useNavigate();
    const cerrarSesion = useCerrarSesion();

    const [reporte, setReporte] = useState<ReporteGrupo | null>(null);
    const [cargando, setCargando] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [temarioActivo, setTemarioActivo] = useState(
        () => searchParams.get('temario') ?? 'todos'
    );
    const [tipoActivo, setTipoActivo] = useState<
        'todos' | 'diagrama' | 'pseudocodigo'
    >(() => {
        const tipo = searchParams.get('tipo');
        return tipo === 'diagrama' || tipo === 'pseudocodigo' ? tipo : 'todos';
    });
    const [estadoActivo, setEstadoActivo] = useState<EstadoReporte>(() => {
        const estado = searchParams.get('estado');
        return estado &&
            [
                'todos',
                'resueltos',
                'no_resueltos',
                'en_progreso',
                'sin_iniciar',
                'por_calificar',
                'calificados',
                'vencidos',
            ].includes(estado)
            ? (estado as EstadoReporte)
            : 'todos';
    });
    const [busqueda, setBusqueda] = useState(() => searchParams.get('q') ?? '');
    const [criterioFecha, setCriterioFecha] = useState<CriterioFecha>(() => {
        const criterio = searchParams.get('fecha');
        return criterio &&
            [
                'creacion',
                'limite',
                'entrega',
                'actividad',
                'inscripcion',
            ].includes(criterio)
            ? (criterio as CriterioFecha)
            : 'entrega';
    });
    const [fechaDesde, setFechaDesde] = useState(
        () => searchParams.get('desde') ?? ''
    );
    const [fechaHasta, setFechaHasta] = useState(
        () => searchParams.get('hasta') ?? ''
    );
    const [vistaActiva, setVistaActiva] = useState<
        'estudiantes' | 'ejercicios'
    >(() => {
        const vista = searchParams.get('vista');
        return vista === 'ejercicios' ? 'ejercicios' : 'estudiantes';
    });
    const [estudiantesExpandidos, setEstudiantesExpandidos] = useState<
        Set<number>
    >(new Set());
    const [ejerciciosExpandidos, setEjerciciosExpandidos] = useState<
        Set<number>
    >(new Set());
    const rolReporte =
        usuario?.rol === 'profesor' || usuario?.rol === 'admin'
            ? usuario.rol
            : null;

    useEffect(() => {
        if (!claveAcceso || !id || !rolReporte) {
            setCargando(false);
            return;
        }

        let activo = true;
        setCargando(true);
        setError(null);

        const cargar = async () => {
            try {
                const datos = await obtenerReporteGrupo(
                    claveAcceso,
                    id,
                    rolReporte
                );
                if (activo) {
                    setReporte(datos);
                }
            } catch (errorDesconocido) {
                if (!activo) return;
                if (esErrorDeSesion(errorDesconocido)) {
                    cerrarSesion();
                    navigate('/');
                    return;
                }
                setError(
                    obtenerMensajeError(
                        errorDesconocido,
                        'No se pudo cargar el reporte del grupo'
                    )
                );
            } finally {
                if (activo) setCargando(false);
            }
        };

        void cargar();
        return () => {
            activo = false;
        };
    }, [claveAcceso, id, rolReporte, cerrarSesion, navigate]);

    const filasBase = useMemo<FilaReporteGrupo[]>(() => {
        if (!reporte) return [];

        const entregasPorPar = new Map(
            (reporte.entregas ?? []).map((entrega) => [
                `${entrega.ejercicio_id}:${entrega.usuario_id}`,
                entrega,
            ]),
        );
        const ahora = new Date();
        const filas: FilaReporteGrupo[] = [];

        reporte.ejercicios.forEach((ejercicio) => {
            if (
                temarioActivo !== 'todos' &&
                ejercicio.temario_id !== Number(temarioActivo)
            ) {
                return;
            }
            if (tipoActivo !== 'todos' && ejercicio.tipo !== tipoActivo) {
                return;
            }

            reporte.estudiantes.forEach((estudiante) => {
                if (
                    ejercicio.asignacion === 'seleccionados' &&
                    !ejercicio.estudiantes_asignados_ids.includes(
                        estudiante.id,
                    )
                ) {
                    return;
                }

                const filaBase = {
                    ejercicio,
                    estudiante,
                    entrega: entregasPorPar.get(
                        `${ejercicio.id}:${estudiante.id}`,
                    ),
                };
                if (
                    !cumpleFiltroFechaReporte(
                        filaBase,
                        criterioFecha,
                        fechaDesde,
                        fechaHasta,
                    )
                ) {
                    return;
                }

                filas.push({
                    ...filaBase,
                    estado: clasificarEntregaReporte(
                        ejercicio,
                        filaBase.entrega,
                        ahora,
                    ),
                });
            });
        });

        return filas;
    }, [
        reporte,
        temarioActivo,
        tipoActivo,
        criterioFecha,
        fechaDesde,
        fechaHasta,
    ]);

    const filasCoincidentes = useMemo(() => {
        const termino = busqueda.trim().toLowerCase();
        return filasBase.filter((fila) => {
            if (!cumpleFiltroEstadoReporte(fila, estadoActivo)) return false;
            if (!termino) return true;

            const texto =
                vistaActiva === 'estudiantes'
                    ? `${fila.estudiante.username} ${fila.estudiante.codigo}`
                    : fila.ejercicio.titulo;
            return texto.toLowerCase().includes(termino);
        });
    }, [filasBase, estadoActivo, busqueda, vistaActiva]);

    const idsEntidadesVisibles = useMemo(() => {
        const ids = new Set(
            filasCoincidentes.map((fila) =>
                vistaActiva === 'estudiantes'
                    ? fila.estudiante.id
                    : fila.ejercicio.id,
            ),
        );
        if (!reporte || estadoActivo !== 'todos') return ids;

        const hayRango = Boolean(fechaDesde || fechaHasta);
        const requiereEntregaEnRango =
            hayRango &&
            (criterioFecha === 'entrega' || criterioFecha === 'actividad');
        if (requiereEntregaEnRango) return ids;

        const termino = busqueda.trim().toLowerCase();
        if (vistaActiva === 'estudiantes') {
            reporte.estudiantes.forEach((estudiante) => {
                if (
                    termino &&
                    !`${estudiante.username} ${estudiante.codigo}`
                        .toLowerCase()
                        .includes(termino)
                ) {
                    return;
                }
                if (
                    hayRango &&
                    criterioFecha === 'inscripcion' &&
                    !fechaEnRangoReporte(
                        estudiante.fecha_union,
                        fechaDesde,
                        fechaHasta,
                    )
                ) {
                    return;
                }
                if (
                    hayRango &&
                    (criterioFecha === 'creacion' ||
                        criterioFecha === 'limite') &&
                    !reporte.ejercicios.some(
                        (ejercicio) =>
                            (temarioActivo === 'todos' ||
                                ejercicio.temario_id ===
                                    Number(temarioActivo)) &&
                            (tipoActivo === 'todos' ||
                                ejercicio.tipo === tipoActivo) &&
                            cumpleFiltroFechaEjercicioReporte(
                                ejercicio,
                                criterioFecha,
                                fechaDesde,
                                fechaHasta,
                            ),
                    )
                ) {
                    return;
                }
                ids.add(estudiante.id);
            });
        } else {
            reporte.ejercicios.forEach((ejercicio) => {
                if (
                    (temarioActivo !== 'todos' &&
                        ejercicio.temario_id !== Number(temarioActivo)) ||
                    (tipoActivo !== 'todos' &&
                        ejercicio.tipo !== tipoActivo) ||
                    (termino &&
                        !ejercicio.titulo.toLowerCase().includes(termino)) ||
                    !cumpleFiltroFechaEjercicioReporte(
                        ejercicio,
                        criterioFecha,
                        fechaDesde,
                        fechaHasta,
                    )
                ) {
                    return;
                }
                if (
                    hayRango &&
                    criterioFecha === 'inscripcion' &&
                    !reporte.estudiantes.some(
                        (estudiante) =>
                            (ejercicio.asignacion !== 'seleccionados' ||
                                ejercicio.estudiantes_asignados_ids.includes(
                                    estudiante.id,
                                )) &&
                            fechaEnRangoReporte(
                                estudiante.fecha_union,
                                fechaDesde,
                                fechaHasta,
                            ),
                    )
                ) {
                    return;
                }
                ids.add(ejercicio.id);
            });
        }

        return ids;
    }, [
        filasCoincidentes,
        vistaActiva,
        reporte,
        estadoActivo,
        fechaDesde,
        fechaHasta,
        criterioFecha,
        busqueda,
        temarioActivo,
        tipoActivo,
    ]);

    const filasMetricas = useMemo(
        () =>
            filasBase.filter((fila) =>
                idsEntidadesVisibles.has(
                    vistaActiva === 'estudiantes'
                        ? fila.estudiante.id
                        : fila.ejercicio.id,
                ),
            ),
        [filasBase, idsEntidadesVisibles, vistaActiva],
    );

    const filasAgrupadas = useMemo(() => {
        const porEstudiante = new Map<number, FilaReporteGrupo[]>();
        const porEjercicio = new Map<number, FilaReporteGrupo[]>();

        filasMetricas.forEach((fila) => {
            const filasEstudiante =
                porEstudiante.get(fila.estudiante.id) ?? [];
            filasEstudiante.push(fila);
            porEstudiante.set(fila.estudiante.id, filasEstudiante);

            const filasEjercicio =
                porEjercicio.get(fila.ejercicio.id) ?? [];
            filasEjercicio.push(fila);
            porEjercicio.set(fila.ejercicio.id, filasEjercicio);
        });

        return { porEstudiante, porEjercicio };
    }, [filasMetricas]);

    const estudiantesVisibles = useMemo<EstudianteVisible[]>(() => {
        if (!reporte) return [];
        return reporte.estudiantes.flatMap((estudiante) => {
            const filas =
                filasAgrupadas.porEstudiante.get(estudiante.id) ?? [];
            if (
                (vistaActiva !== 'estudiantes' || !idsEntidadesVisibles.has(estudiante.id)) &&
                filas.length === 0
            ) {
                return [];
            }
            return [
                {
                    ...estudiante,
                    metricas: calcularMetricasFiltradasReporte(filas),
                },
            ];
        });
    }, [reporte, filasAgrupadas, vistaActiva, idsEntidadesVisibles]);

    const ejerciciosVisibles = useMemo<EjercicioVisible[]>(() => {
        if (!reporte) return [];
        return reporte.ejercicios.flatMap((ejercicio) => {
            const filas =
                filasAgrupadas.porEjercicio.get(ejercicio.id) ?? [];
            if (
                (vistaActiva !== 'ejercicios' ||
                    !idsEntidadesVisibles.has(ejercicio.id)) &&
                filas.length === 0
            ) {
                return [];
            }
            const metricas = calcularMetricasFiltradasReporte(filas);
            return [
                {
                    ...ejercicio,
                    iniciados: metricas.completados + metricas.enProgreso,
                    completados: metricas.completados,
                    enProgreso: metricas.enProgreso,
                    sinIniciar: metricas.sinIniciar,
                    calificados: metricas.calificados,
                    pendientesCalificar: metricas.pendientesCalificar,
                    estudiantesAsignados: metricas.ejerciciosTotales,
                    vencidos: metricas.vencidos,
                },
            ];
        });
    }, [reporte, filasAgrupadas, vistaActiva, idsEntidadesVisibles]);

    const resumenVisible = useMemo(
        () => calcularMetricasFiltradasReporte(filasMetricas),
        [filasMetricas],
    );

    const obtenerEjerciciosFiltradosEstudiante = useCallback(
        (estudianteId: number) =>
            filasCoincidentes
                .filter((fila) => fila.estudiante.id === estudianteId)
                .map(({ ejercicio, entrega, estado }) => ({
                    ejercicio,
                    entrega,
                    estado,
                })),
        [filasCoincidentes],
    );

    const obtenerEstudiantesFiltradosEjercicio = useCallback(
        (ejercicioId: number) =>
            filasCoincidentes
                .filter((fila) => fila.ejercicio.id === ejercicioId)
                .map(({ estudiante, entrega, estado }) => ({
                    estudiante,
                    entrega,
                    estado,
                })),
        [filasCoincidentes],
    );

    const filasGraficaEstudiantes = useMemo(
        () =>
            estudiantesVisibles.map((estudiante) => {
                const ejercicios = obtenerEjerciciosFiltradosEstudiante(
                    estudiante.id,
                );
                return {
                    id: estudiante.id,
                    etiqueta: `${estudiante.username} (${estudiante.codigo})`,
                    conteos: crearConteosEstado(
                        ejercicios.map((ejercicio) => ejercicio.estado),
                    ),
                };
            }),
        [
            estudiantesVisibles,
            obtenerEjerciciosFiltradosEstudiante,
        ],
    );

    const filasGraficaEjercicios = useMemo(
        () =>
            ejerciciosVisibles.map((ejercicio) => {
                const estudiantes = obtenerEstudiantesFiltradosEjercicio(
                    ejercicio.id,
                );
                return {
                    id: ejercicio.id,
                    etiqueta: `${ejercicio.titulo} · ${ejercicio.temario}`,
                    conteos: crearConteosEstado(
                        estudiantes.map((item) => item.estado),
                    ),
                };
            }),
        [
            ejerciciosVisibles,
            obtenerEstudiantesFiltradosEjercicio,
        ],
    );

    const alternarEstudianteExpandido = (estudianteId: number) => {
        setEstudiantesExpandidos((prev) => {
            const next = new Set(prev);
            if (next.has(estudianteId)) {
                next.delete(estudianteId);
            } else {
                next.add(estudianteId);
            }
            return next;
        });
    };

    const alternarTodosEstudiantes = () => {
        setEstudiantesExpandidos((prev) => {
            if (prev.size === estudiantesVisibles.length) {
                return new Set();
            }
            return new Set(estudiantesVisibles.map((e) => e.id));
        });
    };

    const alternarEjercicioExpandido = (ejercicioId: number) => {
        setEjerciciosExpandidos((prev) => {
            const next = new Set(prev);
            if (next.has(ejercicioId)) {
                next.delete(ejercicioId);
            } else {
                next.add(ejercicioId);
            }
            return next;
        });
    };

    const alternarTodosEjercicios = () => {
        setEjerciciosExpandidos((prev) => {
            if (prev.size === ejerciciosVisibles.length) {
                return new Set();
            }
            return new Set(ejerciciosVisibles.map((e) => e.id));
        });
    };

    const etiquetaFiltroParaDetalle = useMemo(() => {
        switch (estadoActivo) {
            case 'no_resueltos':
                return 'Ejercicios pendientes / no resueltos';
            case 'resueltos':
                return 'Ejercicios completados';
            case 'en_progreso':
                return 'Ejercicios en progreso';
            case 'sin_iniciar':
                return 'Ejercicios sin iniciar';
            case 'por_calificar':
                return 'Ejercicios por calificar';
            case 'calificados':
                return 'Ejercicios calificados';
            case 'vencidos':
                return 'Ejercicios vencidos sin completar';
            default:
                return 'Ejercicios filtrados';
        }
    }, [estadoActivo]);

    if (!rolReporte) return null;

    if (cargando) {
        return (
            <AppShell>
                <PantallaCargando mensaje="Cargando reporte del grupo..." />
            </AppShell>
        );
    }

    const volverA =
        rolReporte === 'admin' ? '/admin?tab=grupos' : `/grupos/${id}`;
    const temarioImpresion =
        temarioActivo === 'todos'
            ? 'Todos'
            : (reporte?.temarios.find(
                  (temario) => temario.id === Number(temarioActivo)
              )?.nombre ?? 'Temario seleccionado');
    const tipoImpresion =
        tipoActivo === 'diagrama'
            ? 'Diagrama'
            : tipoActivo === 'pseudocodigo'
              ? 'Pseudocódigo'
              : 'Todos';
    const estadosImpresion: Record<EstadoReporte, string> = {
        todos: 'Todos',
        resueltos: 'Resueltos',
        no_resueltos: 'No resueltos',
        en_progreso: 'En progreso',
        sin_iniciar: 'Sin iniciar',
        por_calificar: 'Por calificar',
        calificados: 'Calificados',
        vencidos: 'Vencidos',
    };
    const fechasImpresion: Record<CriterioFecha, string> = {
        creacion: 'Creación del ejercicio',
        limite: 'Fecha límite',
        entrega: 'Fecha de entrega',
        actividad: 'Última actividad',
        inscripcion: 'Inscripción',
    };
    const resumenFiltrosImpresion = [
        `Temario: ${temarioImpresion}`,
        `Tipo: ${tipoImpresion}`,
        `Estado: ${estadosImpresion[estadoActivo]}`,
        `Búsqueda: ${busqueda.trim() || 'Todos'}`,
        `Fecha: ${fechasImpresion[criterioFecha]} (${fechaDesde || '—'} a ${fechaHasta || '—'})`,
    ].join(' · ');

    return (
        <AppShell>
            <main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8">
                <div>
                    <Link
                        to={volverA}
                        className="text-sm text-gray-400 hover:text-white"
                    >
                        ← Volver
                    </Link>
                    {reporte && (
                        <>
                            <h1 className="mt-3 text-3xl font-bold text-white">
                                Reporte: {reporte.grupo.nombre}
                            </h1>
                            <p className="mt-1 text-sm text-gray-400">
                                Profesor: {reporte.grupo.profesor.username}
                            </p>
                        </>
                    )}
                </div>

                <div className="flex border-b border-white/10">
                    <button
                        type="button"
                        onClick={() => {
                            setVistaActiva('estudiantes');
                            setBusqueda('');
                        }}
                        className={`flex items-center gap-2 border-b-2 px-6 py-3 text-sm font-bold transition-all ${
                            vistaActiva === 'estudiantes'
                                ? 'border-[#FF7C02] text-[#FF9A3D]'
                                : 'border-transparent text-gray-400 hover:text-white'
                        }`}
                    >
                        <span>👥 Reporte por Estudiantes</span>
                        {reporte && (
                            <span
                                className={`rounded-full px-2 py-0.5 text-xs ${
                                    vistaActiva === 'estudiantes'
                                        ? 'bg-[#FF7C02]/20 text-[#FF9A3D]'
                                        : 'bg-white/10 text-gray-300'
                                }`}
                            >
                                {estudiantesVisibles.length}
                            </span>
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setVistaActiva('ejercicios');
                            setBusqueda('');
                        }}
                        className={`flex items-center gap-2 border-b-2 px-6 py-3 text-sm font-bold transition-all ${
                            vistaActiva === 'ejercicios'
                                ? 'border-[#FF7C02] text-[#FF9A3D]'
                                : 'border-transparent text-gray-400 hover:text-white'
                        }`}
                    >
                        <span>📝 Reporte por Ejercicios</span>
                        {reporte && (
                            <span
                                className={`rounded-full px-2 py-0.5 text-xs ${
                                    vistaActiva === 'ejercicios'
                                        ? 'bg-[#FF7C02]/20 text-[#FF9A3D]'
                                        : 'bg-white/10 text-gray-300'
                                }`}
                            >
                                {ejerciciosVisibles.length}
                            </span>
                        )}
                    </button>
                </div>

                {error ? (
                    <p className="rounded-2xl border border-red-400/20 bg-red-500/10 p-5 text-sm text-red-300">
                        {error}
                    </p>
                ) : reporte ? (
                    <>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <p className="text-sm text-gray-400">
                                El reporte incluye únicamente los ejercicios de
                                este grupo.
                            </p>
                            <button
                                type="button"
                                onClick={() => {
                                    setTemarioActivo('todos');
                                    setTipoActivo('todos');
                                    setEstadoActivo('todos');
                                    setBusqueda('');
                                    setCriterioFecha('entrega');
                                    setFechaDesde('');
                                    setFechaHasta('');
                                }}
                                className="rounded-xl border border-white/10 px-3 py-2 text-sm text-gray-300 hover:border-[#FF7C02]/50 hover:text-white"
                            >
                                Limpiar filtros
                            </button>
                        </div>

                        <section className="rounded-2xl border border-white/10 bg-white/5 p-4">
                            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                                <label className="text-sm text-gray-300">
                                    Temario
                                    <select
                                        value={temarioActivo}
                                        onChange={(event) =>
                                            setTemarioActivo(event.target.value)
                                        }
                                        className="mt-1 w-full rounded-xl border border-white/10 bg-[#181818] px-3 py-2 text-white focus:border-[#FF7C02] focus:outline-none"
                                    >
                                        <option value="todos">Todos</option>
                                        {reporte.temarios.map((temario) => (
                                            <option
                                                key={temario.id}
                                                value={temario.id}
                                            >
                                                {temario.nombre}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <label className="text-sm text-gray-300">
                                    Tipo
                                    <select
                                        value={tipoActivo}
                                        onChange={(event) =>
                                            setTipoActivo(
                                                event.target.value as
                                                    | 'todos'
                                                    | 'diagrama'
                                                    | 'pseudocodigo'
                                            )
                                        }
                                        className="mt-1 w-full rounded-xl border border-white/10 bg-[#181818] px-3 py-2 text-white focus:border-[#FF7C02] focus:outline-none"
                                    >
                                        <option value="todos">Todos</option>
                                        <option value="diagrama">
                                            Diagrama
                                        </option>
                                        <option value="pseudocodigo">
                                            Pseudocódigo
                                        </option>
                                    </select>
                                </label>
                                <label className="text-sm text-gray-300">
                                    Estado
                                    <select
                                        value={estadoActivo}
                                        onChange={(event) =>
                                            setEstadoActivo(
                                                event.target
                                                    .value as EstadoReporte
                                            )
                                        }
                                        className="mt-1 w-full rounded-xl border border-white/10 bg-[#181818] px-3 py-2 text-white focus:border-[#FF7C02] focus:outline-none"
                                    >
                                        <option value="todos">Todos</option>
                                        <option value="resueltos">
                                            Resueltos
                                        </option>
                                        <option value="no_resueltos">
                                            No resueltos
                                        </option>
                                        <option value="en_progreso">
                                            En progreso
                                        </option>
                                        <option value="sin_iniciar">
                                            Sin iniciar
                                        </option>
                                        <option value="por_calificar">
                                            Por calificar
                                        </option>
                                        <option value="calificados">
                                            Calificados
                                        </option>
                                        <option value="vencidos">
                                            Vencidos
                                        </option>
                                    </select>
                                </label>
                                <label className="text-sm text-gray-300">
                                    {vistaActiva === 'estudiantes'
                                        ? 'Buscar estudiante'
                                        : 'Buscar ejercicio'}
                                    <input
                                        value={busqueda}
                                        onChange={(event) =>
                                            setBusqueda(event.target.value)
                                        }
                                        placeholder={
                                            vistaActiva === 'estudiantes'
                                                ? 'Nombre o código SIS'
                                                : 'Título de ejercicio'
                                        }
                                        className="mt-1 w-full rounded-xl border border-white/10 bg-[#181818] px-3 py-2 text-white placeholder:text-gray-600 focus:border-[#FF7C02] focus:outline-none"
                                    />
                                </label>
                            </div>
                            <div className="mt-3 grid gap-3 md:grid-cols-3">
                                <label className="text-sm text-gray-300">
                                    Filtrar por fecha
                                    <select
                                        value={criterioFecha}
                                        onChange={(event) =>
                                            setCriterioFecha(
                                                event.target
                                                    .value as CriterioFecha
                                            )
                                        }
                                        className="mt-1 w-full rounded-xl border border-white/10 bg-[#181818] px-3 py-2 text-white focus:border-[#FF7C02] focus:outline-none"
                                    >
                                        <option value="creacion">
                                            Creación del ejercicio
                                        </option>
                                        <option value="limite">
                                            Fecha límite
                                        </option>
                                        <option value="entrega">
                                            Fecha de entrega
                                        </option>
                                        <option value="actividad">
                                            Última actividad
                                        </option>
                                        <option value="inscripcion">
                                            Inscripción
                                        </option>
                                    </select>
                                </label>
                                <label className="text-sm text-gray-300">
                                    Desde
                                    <input
                                        type="date"
                                        value={fechaDesde}
                                        onChange={(event) =>
                                            setFechaDesde(event.target.value)
                                        }
                                        className="mt-1 w-full rounded-xl border border-white/10 bg-[#181818] px-3 py-2 text-white"
                                    />
                                </label>
                                <label className="text-sm text-gray-300">
                                    Hasta
                                    <input
                                        type="date"
                                        value={fechaHasta}
                                        onChange={(event) =>
                                            setFechaHasta(event.target.value)
                                        }
                                        className="mt-1 w-full rounded-xl border border-white/10 bg-[#181818] px-3 py-2 text-white"
                                    />
                                </label>
                            </div>
                        </section>

                        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
                            <TarjetaReporte
                                titulo="Estudiantes"
                                valor={formatearNumero(
                                    estudiantesVisibles.length
                                )}
                                detalle="Inscritos en el grupo"
                            />
                            <TarjetaReporte
                                titulo="Ejercicios"
                                valor={formatearNumero(
                                    ejerciciosVisibles.length
                                )}
                                detalle="En el filtro seleccionado"
                            />
                            <TarjetaReporte
                                titulo="Avance"
                                valor={`${resumenVisible.avancePorcentaje}%`}
                                detalle={`${resumenVisible.completados} entregas completadas`}
                            />
                            <TarjetaReporte
                                titulo="Por calificar"
                                valor={formatearNumero(
                                    resumenVisible.pendientesCalificar
                                )}
                                detalle="Entregadas y pendientes de revisión"
                            />
                            <TarjetaReporte
                                titulo="Vencidos"
                                valor={formatearNumero(resumenVisible.vencidos)}
                                detalle="Sin completar y con fecha límite pasada"
                            />
                        </section>

                        {vistaActiva === 'estudiantes' && (
                            <section className="reporte-seccion-impresion reporte-seccion-estudiantes-impresion rounded-2xl border border-white/10 bg-white/5 p-5 shadow-lg">
                                <header className="reporte-solo-impresion">
                                    <h1>Avance por estudiante</h1>
                                    <p>Grupo: {reporte.grupo.nombre}</p>
                                    <p>
                                        Generado:{' '}
                                        {new Date().toLocaleDateString(
                                            'es-BO',
                                            {
                                                year: 'numeric',
                                                month: 'long',
                                                day: 'numeric',
                                            }
                                        )}
                                    </p>
                                    <p>Filtros: {resumenFiltrosImpresion}</p>
                                    <p>
                                        Estudiantes incluidos:{' '}
                                        {estudiantesVisibles.length}
                                    </p>
                                    <p>
                                        {resumenVisible.enProgreso} en progreso
                                        · {resumenVisible.sinIniciar} sin
                                        iniciar · {resumenVisible.vencidos}{' '}
                                        vencidos
                                    </p>
                                </header>
                                <div className="ocultar-en-impresion flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex flex-wrap items-center gap-3">
                                        <h2 className="text-xl font-bold text-white">
                                            Avance por estudiante
                                        </h2>
                                        <button
                                            type="button"
                                            onClick={alternarTodosEstudiantes}
                                            className="rounded-lg border border-white/20 bg-white/5 px-2.5 py-1 text-xs font-semibold text-gray-300 transition-colors hover:border-white/40 hover:text-white"
                                        >
                                            {estudiantesExpandidos.size ===
                                                estudiantesVisibles.length &&
                                            estudiantesVisibles.length > 0
                                                ? 'Colapsar todos'
                                                : 'Expandir todos'}
                                        </button>
                                    </div>
                                    <span className="text-xs text-gray-400">
                                        {resumenVisible.enProgreso} en progreso
                                        · {resumenVisible.sinIniciar} sin
                                        iniciar · {resumenVisible.vencidos}{' '}
                                        vencidos
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            imprimirSeccionReporte(
                                                'estudiantes'
                                            )
                                        }
                                        className="rounded-xl bg-[#FF7C02] px-4 py-2 text-sm font-bold text-black hover:brightness-110"
                                    >
                                        Imprimir / guardar PDF
                                    </button>
                                </div>

                                {estudiantesVisibles.length === 0 ? (
                                    <>
                                        <p className="reporte-tabla-pantalla mt-5 rounded-xl border border-dashed border-white/15 px-4 py-8 text-center text-sm text-gray-400">
                                            {reporte.estudiantes.length === 0
                                                ? 'Todavía no hay estudiantes inscritos en este grupo.'
                                                : 'No hay estudiantes que coincidan con los filtros actuales.'}
                                        </p>
                                        <p className="reporte-tabla-impresion">
                                            No hay estudiantes que coincidan con
                                            los filtros actuales.
                                        </p>
                                    </>
                                ) : (
                                    <>
                                        <div className="reporte-tabla-pantalla mt-5 overflow-x-auto">
                                            <table className="w-full min-w-[850px] border-separate border-spacing-y-2 text-left text-sm">
                                                <thead>
                                                    <tr className="text-xs uppercase tracking-wider text-gray-400">
                                                        <th className="px-3 py-2">
                                                            Estudiante
                                                        </th>
                                                        <th className="px-3 py-2">
                                                            Progreso
                                                        </th>
                                                        <th className="px-3 py-2">
                                                            Estado de entregas
                                                        </th>
                                                        <th className="px-3 py-2">
                                                            Calificación
                                                        </th>
                                                        <th className="px-3 py-2">
                                                            Última actividad
                                                        </th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {estudiantesVisibles.map(
                                                        ({
                                                            id: estudianteId,
                                                            username,
                                                            codigo,
                                                            correo,
                                                            metricas,
                                                        }) => {
                                                            const estaExpandido =
                                                                estudiantesExpandidos.has(
                                                                    estudianteId
                                                                );
                                                            const ejerciciosEstudiante =
                                                                obtenerEjerciciosFiltradosEstudiante(
                                                                    estudianteId
                                                                );
                                                            return (
                                                                <React.Fragment
                                                                    key={
                                                                        estudianteId
                                                                    }
                                                                >
                                                                    <tr className="bg-[#181818]">
                                                                        <td className="rounded-l-xl px-3 py-3">
                                                                            <span className="font-semibold text-white">
                                                                                {
                                                                                    username
                                                                                }
                                                                            </span>
                                                                            <span className="mt-1 block font-mono text-xs text-gray-500">
                                                                                {
                                                                                    codigo
                                                                                }
                                                                            </span>
                                                                            {correo && (
                                                                                <span className="mt-0.5 block text-xs text-gray-400">
                                                                                    {
                                                                                        correo
                                                                                    }
                                                                                </span>
                                                                            )}
                                                                            <div className="mt-2 flex flex-wrap items-center gap-2">
                                                                                <Link
                                                                                    to={`/grupos/${id}/reporte/estudiantes/${estudianteId}?${new URLSearchParams(
                                                                                        {
                                                                                            temario:
                                                                                                temarioActivo,
                                                                                            tipo: tipoActivo,
                                                                                            vista: 'estudiantes',
                                                                                            estado: estadoActivo,
                                                                                            q: busqueda,
                                                                                            fecha: criterioFecha,
                                                                                            desde: fechaDesde,
                                                                                            hasta: fechaHasta,
                                                                                        }
                                                                                    ).toString()}`}
                                                                                    className="inline-flex rounded-lg border border-[#FF7C02]/40 px-2.5 py-1 text-xs font-medium text-[#FF9A3D] hover:bg-[#FF7C02]/10"
                                                                                >
                                                                                    Ver
                                                                                    detalle
                                                                                </Link>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() =>
                                                                                        alternarEstudianteExpandido(
                                                                                            estudianteId
                                                                                        )
                                                                                    }
                                                                                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                                                                                        estaExpandido
                                                                                            ? 'bg-[#FF7C02] text-black shadow-sm'
                                                                                            : 'border border-white/20 bg-white/5 text-gray-300 hover:border-white/40 hover:text-white'
                                                                                    }`}
                                                                                >
                                                                                    <span>
                                                                                        {estaExpandido
                                                                                            ? '▲ Ocultar'
                                                                                            : '▼ Ver'}{' '}
                                                                                        {
                                                                                            etiquetaFiltroParaDetalle
                                                                                        }
                                                                                    </span>
                                                                                    <span
                                                                                        className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                                                                                            estaExpandido
                                                                                                ? 'bg-black/20 text-black'
                                                                                                : 'bg-white/10 text-white'
                                                                                        }`}
                                                                                    >
                                                                                        {
                                                                                            ejerciciosEstudiante.length
                                                                                        }
                                                                                    </span>
                                                                                </button>
                                                                            </div>
                                                                        </td>
                                                                        <td className="px-3 py-3">
                                                                            <div className="flex items-center gap-2">
                                                                                <div className="h-2 w-24 overflow-hidden rounded-full bg-white/10">
                                                                                    <div
                                                                                        className="h-full rounded-full bg-[#FF7C02]"
                                                                                        style={{
                                                                                            width: `${metricas.avancePorcentaje}%`,
                                                                                        }}
                                                                                    />
                                                                                </div>
                                                                                <span className="text-gray-300">
                                                                                    {
                                                                                        metricas.completados
                                                                                    }

                                                                                    /
                                                                                    {
                                                                                        metricas.ejerciciosTotales
                                                                                    }{' '}
                                                                                    (
                                                                                    {
                                                                                        metricas.avancePorcentaje
                                                                                    }
                                                                                    %)
                                                                                </span>
                                                                            </div>
                                                                        </td>
                                                                        <td className="px-3 py-3 text-xs text-gray-300">
                                                                            {
                                                                                metricas.enProgreso
                                                                            }{' '}
                                                                            en
                                                                            progreso
                                                                            ·{' '}
                                                                            {
                                                                                metricas.sinIniciar
                                                                            }{' '}
                                                                            sin
                                                                            iniciar
                                                                            {' '}
                                                                            ·{' '}
                                                                            {
                                                                                metricas.vencidos
                                                                            }{' '}
                                                                            vencidos
                                                                        </td>
                                                                        <td className="px-3 py-3 text-xs text-gray-300">
                                                                            {
                                                                                metricas.calificados
                                                                            }
                                                                            /
                                                                            {
                                                                                metricas.ejerciciosTotales
                                                                            }{' '}
                                                                            calificados
                                                                            ·{' '}
                                                                            {
                                                                                metricas.puntosCalificados
                                                                            }
                                                                            /
                                                                            {
                                                                                metricas.puntosMaximosCalificados
                                                                            }{' '}
                                                                            pts
                                                                        </td>
                                                                        <td className="rounded-r-xl px-3 py-3 text-xs text-gray-400">
                                                                            {formatearFechaHora(
                                                                                metricas.ultimaActividad
                                                                            )}
                                                                        </td>
                                                                    </tr>
                                                                    {estaExpandido && (
                                                                        <tr className="bg-[#121212]">
                                                                            <td
                                                                                colSpan={
                                                                                    5
                                                                                }
                                                                                className="rounded-xl border border-white/10 p-4"
                                                                            >
                                                                                <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2">
                                                                                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#FF9A3D]">
                                                                                        {
                                                                                            etiquetaFiltroParaDetalle
                                                                                        }{' '}
                                                                                        de{' '}
                                                                                        {
                                                                                            username
                                                                                        }{' '}
                                                                                        (
                                                                                        {
                                                                                            ejerciciosEstudiante.length
                                                                                        }

                                                                                        )
                                                                                    </h4>
                                                                                    <span className="text-xs text-gray-400">
                                                                                        Filtro
                                                                                        activo:{' '}
                                                                                        {
                                                                                            etiquetaFiltroParaDetalle
                                                                                        }
                                                                                    </span>
                                                                                </div>
                                                                                {ejerciciosEstudiante.length ===
                                                                                0 ? (
                                                                                    <p className="py-2 text-center text-xs text-gray-400 italic">
                                                                                        No
                                                                                        hay
                                                                                        ejercicios
                                                                                        que
                                                                                        coincidan
                                                                                        con
                                                                                        los
                                                                                        filtros
                                                                                        seleccionados
                                                                                        para
                                                                                        este
                                                                                        estudiante.
                                                                                    </p>
                                                                                ) : (
                                                                                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                                                                                        {ejerciciosEstudiante.map(
                                                                                            ({
                                                                                                ejercicio,
                                                                                                entrega,
                                                                                                estado,
                                                                                            }) => (
                                                                                                <div
                                                                                                    key={
                                                                                                        ejercicio.id
                                                                                                    }
                                                                                                    className="flex flex-col justify-between rounded-lg border border-white/10 bg-[#1e1e1e] p-3 text-xs hover:border-[#FF7C02]/40"
                                                                                                >
                                                                                                    <div>
                                                                                                        <div className="flex items-start justify-between gap-2">
                                                                                                            <span className="font-semibold text-white">
                                                                                                                {
                                                                                                                    ejercicio.titulo
                                                                                                                }
                                                                                                            </span>
                                                                                                            <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] uppercase font-bold text-gray-300">
                                                                                                                {
                                                                                                                    ejercicio.tipo
                                                                                                                }
                                                                                                            </span>
                                                                                                        </div>
                                                                                                        <span className="mt-1 block text-[11px] text-gray-400">
                                                                                                            Temario:{' '}
                                                                                                            {
                                                                                                                ejercicio.temario
                                                                                                            }
                                                                                                        </span>
                                                                                                    </div>
                                                                                                    <div className="mt-3 flex items-center justify-between border-t border-white/5 pt-2 text-[11px]">
                                                                                                        <div className="flex items-center gap-1.5">
                                                                                                            <span
                                                                                                                className={`inline-block h-2 w-2 rounded-full ${
                                                                                                                    estado ===
                                                                                                                    'calificado'
                                                                                                                        ? 'bg-emerald-400'
                                                                                                                        : estado ===
                                                                                                                            'por_calificar'
                                                                                                                          ? 'bg-sky-400'
                                                                                                                          : estado ===
                                                                                                                                  'vencido'
                                                                                                                                ? 'bg-red-400'
                                                                                                                                : estado ===
                                                                                                                              'en_progreso'
                                                                                                                            ? 'bg-amber-400'
                                                                                                                            : 'bg-gray-500'
                                                                                                                }`}
                                                                                                            />
                                                                                                            <span className="font-medium capitalize text-gray-300">
                                                                                                                {estado ===
                                                                                                                'por_calificar'
                                                                                                                    ? 'Por calificar'
                                                                                                                    : estado ===
                                                                                                                        'vencido'
                                                                                                                      ? 'Vencido'
                                                                                                                      : estado ===
                                                                                                                        'sin_iniciar'
                                                                                                                      ? 'Sin iniciar'
                                                                                                                      : estado ===
                                                                                                                          'en_progreso'
                                                                                                                        ? 'En progreso'
                                                                                                                        : estado}
                                                                                                            </span>
                                                                                                        </div>
                                                                                                        {entrega &&
                                                                                                            (entrega.puntos_profesor !==
                                                                                                                null ||
                                                                                                                entrega.puntos !==
                                                                                                                    undefined) && (
                                                                                                                <span className="font-bold text-[#FF9A3D]">
                                                                                                                    {entrega.puntos_profesor ??
                                                                                                                        entrega.puntos}{' '}
                                                                                                                    /{' '}
                                                                                                                    {
                                                                                                                        ejercicio.puntos
                                                                                                                    }{' '}
                                                                                                                    pts
                                                                                                                </span>
                                                                                                            )}
                                                                                                    </div>
                                                                                                    <div className="mt-2.5 flex items-center justify-between pt-1">
                                                                                                        <span className="text-[10px] text-gray-500">
                                                                                                            {entrega?.fecha_completado
                                                                                                                ? `Entregado: ${formatearFechaHora(entrega.fecha_completado)}`
                                                                                                                : entrega?.updatedAt
                                                                                                                  ? `Actividad: ${formatearFechaHora(entrega.updatedAt)}`
                                                                                                                  : 'Sin entregas'}
                                                                                                        </span>
                                                                                                        {/* <Link
                                                                                                    to={`/grupos/${id}/ejercicios/${ejercicio.id}/${ejercicio.tipo === 'pseudocodigo' ? 'pseudocodigo' : 'diagrama'}?revisarEstudiante=${estudianteId}`}
                                                                                                    className="font-medium text-[#FF7C02] hover:underline"
                                                                                                >
                                                                                                    Ver tablero ➔
                                                                                                </Link> */}
                                                                                                    </div>
                                                                                                </div>
                                                                                            )
                                                                                        )}
                                                                                    </div>
                                                                                )}
                                                                            </td>
                                                                        </tr>
                                                                    )}
                                                                </React.Fragment>
                                                            );
                                                        }
                                                    )}
                                                </tbody>
                                            </table>
                                        </div>
                                        <div className="reporte-tabla-impresion">
                                            <table>
                                                <thead>
                                                    <tr>
                                                        <th>Estudiante</th>
                                                        <th>Progreso</th>
                                                        <th>
                                                            Estado de entregas
                                                        </th>
                                                        <th>Calificación</th>
                                                        <th>
                                                            Última actividad
                                                        </th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {estudiantesVisibles.map(
                                                        ({
                                                            id: estudianteId,
                                                            username,
                                                            codigo,
                                                            correo,
                                                            metricas,
                                                        }) => (
                                                            <tr
                                                                key={
                                                                    estudianteId
                                                                }
                                                            >
                                                                <td>
                                                                    <div>
                                                                        {
                                                                            username
                                                                        }{' '}
                                                                        (
                                                                        {codigo}
                                                                        )
                                                                    </div>
                                                                    {correo && (
                                                                        <div
                                                                            style={{
                                                                                fontSize:
                                                                                    '7pt',
                                                                                color: '#555',
                                                                            }}
                                                                        >
                                                                            {
                                                                                correo
                                                                            }
                                                                        </div>
                                                                    )}
                                                                </td>
                                                                <td>
                                                                    {
                                                                        metricas.completados
                                                                    }
                                                                    /
                                                                    {
                                                                        metricas.ejerciciosTotales
                                                                    }{' '}
                                                                    (
                                                                    {
                                                                        metricas.avancePorcentaje
                                                                    }
                                                                    %)
                                                                </td>
                                                                <td>
                                                                    {
                                                                        metricas.enProgreso
                                                                    }{' '}
                                                                    en progreso
                                                                    ·{' '}
                                                                    {
                                                                        metricas.sinIniciar
                                                                    }{' '}
                                                                    sin iniciar
                                                                    {' '}
                                                                    ·{' '}
                                                                    {
                                                                        metricas.vencidos
                                                                    }{' '}
                                                                    vencidos
                                                                </td>
                                                                <td>
                                                                    {
                                                                        metricas.calificados
                                                                    }
                                                                    /
                                                                    {
                                                                        metricas.ejerciciosTotales
                                                                    }{' '}
                                                                    calificados
                                                                    ·{' '}
                                                                    {
                                                                        metricas.puntosCalificados
                                                                    }
                                                                    /
                                                                    {
                                                                        metricas.puntosMaximosCalificados
                                                                    }{' '}
                                                                    pts
                                                                </td>
                                                                <td>
                                                                    {formatearFechaHora(
                                                                        metricas.ultimaActividad
                                                                    )}
                                                                </td>
                                                            </tr>
                                                        )
                                                    )}
                                                </tbody>
                                            </table>
                                        </div>
                                        <div className="reporte-tabla-impresion">
                                            {estudiantesVisibles.map(
                                                (estudiante) => {
                                                    const ejerciciosEstudiante =
                                                        obtenerEjerciciosFiltradosEstudiante(
                                                            estudiante.id,
                                                        );
                                                    return (
                                                        <section
                                                            key={estudiante.id}
                                                        >
                                                            <h2
                                                                style={{
                                                                    margin: '14px 0 6px',
                                                                    fontSize:
                                                                        '12pt',
                                                                }}
                                                            >
                                                                Ejercicios
                                                                filtrados de{' '}
                                                                {
                                                                    estudiante.username
                                                                }{' '}
                                                                (
                                                                {
                                                                    ejerciciosEstudiante.length
                                                                }
                                                                )
                                                            </h2>
                                                            {ejerciciosEstudiante.length ===
                                                            0 ? (
                                                                <p>
                                                                    No hay
                                                                    ejercicios
                                                                    que
                                                                    coincidan
                                                                    con los
                                                                    filtros
                                                                    seleccionados.
                                                                </p>
                                                            ) : (
                                                                <table>
                                                                    <thead>
                                                                        <tr>
                                                                            <th>
                                                                                Ejercicio
                                                                            </th>
                                                                            <th>
                                                                                Temario
                                                                            </th>
                                                                            <th>
                                                                                Tipo
                                                                            </th>
                                                                            <th>
                                                                                Estado
                                                                            </th>
                                                                            <th>
                                                                                Puntaje
                                                                            </th>
                                                                            <th>
                                                                                Entrega
                                                                                /
                                                                                actividad
                                                                            </th>
                                                                        </tr>
                                                                    </thead>
                                                                    <tbody>
                                                                        {ejerciciosEstudiante.map(
                                                                            ({
                                                                                ejercicio,
                                                                                entrega,
                                                                                estado,
                                                                            }) => {
                                                                                const puntos =
                                                                                    entrega?.puntos_profesor ??
                                                                                    entrega?.puntos;
                                                                                const actividad =
                                                                                    entrega?.fecha_completado ??
                                                                                    entrega?.ultima_actividad ??
                                                                                    null;
                                                                                const etiquetaEstado =
                                                                                    estado ===
                                                                                    'por_calificar'
                                                                                        ? 'Por calificar'
                                                                                        : estado ===
                                                                                            'sin_iniciar'
                                                                                          ? 'Sin iniciar'
                                                                                          : estado ===
                                                                                              'en_progreso'
                                                                                            ? 'En progreso'
                                                                                            : estado ===
                                                                                                'vencido'
                                                                                              ? 'Vencido'
                                                                                              : 'Calificado';
                                                                                return (
                                                                                    <tr
                                                                                        key={
                                                                                            ejercicio.id
                                                                                        }
                                                                                    >
                                                                                        <td>
                                                                                            {
                                                                                                ejercicio.titulo
                                                                                            }
                                                                                        </td>
                                                                                        <td>
                                                                                            {
                                                                                                ejercicio.temario
                                                                                            }
                                                                                        </td>
                                                                                        <td>
                                                                                            {
                                                                                                ejercicio.tipo
                                                                                            }
                                                                                        </td>
                                                                                        <td>
                                                                                            {
                                                                                                etiquetaEstado
                                                                                            }
                                                                                        </td>
                                                                                        <td>
                                                                                            {puntos !==
                                                                                            null &&
                                                                                            puntos !==
                                                                                                undefined
                                                                                                ? `${puntos}/${ejercicio.puntos} pts`
                                                                                                : `—/${ejercicio.puntos} pts`}
                                                                                        </td>
                                                                                        <td>
                                                                                            {actividad
                                                                                                ? formatearFechaHora(
                                                                                                      actividad,
                                                                                                  )
                                                                                                : 'Sin entrega'}
                                                                                        </td>
                                                                                    </tr>
                                                                                );
                                                                            },
                                                                        )}
                                                                    </tbody>
                                                                </table>
                                                            )}
                                                        </section>
                                                    );
                                                },
                                            )}
                                        </div>
                                    </>
                                )}
                                <GraficaBarrasApiladasReporte
                                    titulo="Ejercicios por estado y estudiante"
                                    filas={filasGraficaEstudiantes}
                                />
                                <GraficaPastelReporte
                                    titulo="Distribución general de ejercicios por estado"
                                    filas={filasGraficaEstudiantes}
                                />
                            </section>
                        )}

                        {vistaActiva === 'ejercicios' && (
                            <section className="reporte-seccion-impresion reporte-seccion-ejercicios-impresion rounded-2xl border border-white/10 bg-white/5 p-5 shadow-lg">
                                <header className="reporte-solo-impresion">
                                    <h1>Avance por ejercicio</h1>
                                    <p>Grupo: {reporte.grupo.nombre}</p>
                                    <p>
                                        Generado:{' '}
                                        {new Date().toLocaleDateString(
                                            'es-BO',
                                            {
                                                year: 'numeric',
                                                month: 'long',
                                                day: 'numeric',
                                            }
                                        )}
                                    </p>
                                    <p>Filtros: {resumenFiltrosImpresion}</p>
                                    <p>
                                        Ejercicios incluidos:{' '}
                                        {ejerciciosVisibles.length}
                                    </p>
                                </header>
                                <div className="ocultar-en-impresion flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex flex-wrap items-center gap-3">
                                        <h2 className="text-xl font-bold text-white">
                                            Avance por ejercicio
                                        </h2>
                                        <button
                                            type="button"
                                            onClick={alternarTodosEjercicios}
                                            className="rounded-lg border border-white/20 bg-white/5 px-2.5 py-1 text-xs font-semibold text-gray-300 transition-colors hover:border-white/40 hover:text-white"
                                        >
                                            {ejerciciosExpandidos.size ===
                                                ejerciciosVisibles.length &&
                                            ejerciciosVisibles.length > 0
                                                ? 'Colapsar todos'
                                                : 'Expandir todos'}
                                        </button>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            imprimirSeccionReporte('ejercicios')
                                        }
                                        className="rounded-xl bg-[#FF7C02] px-4 py-2 text-sm font-bold text-black hover:brightness-110"
                                    >
                                        Imprimir / guardar PDF
                                    </button>
                                </div>
                                {ejerciciosVisibles.length === 0 ? (
                                    <>
                                        <p className="reporte-tabla-pantalla mt-5 rounded-xl border border-dashed border-white/15 px-4 py-8 text-center text-sm text-gray-400">
                                            No hay ejercicios que coincidan con
                                            los filtros actuales.
                                        </p>
                                        <p className="reporte-tabla-impresion">
                                            No hay ejercicios que coincidan con
                                            los filtros actuales.
                                        </p>
                                    </>
                                ) : (
                                    <>
                                        <div className="reporte-tabla-pantalla mt-5 overflow-x-auto">
                                            <table className="w-full min-w-[1020px] border-separate border-spacing-y-2 text-left text-sm">
                                                <thead>
                                                    <tr className="text-xs uppercase tracking-wider text-gray-400">
                                                        <th className="px-3 py-2">
                                                            Ejercicio
                                                        </th>
                                                        <th className="px-3 py-2">
                                                            Puntaje máx.
                                                        </th>
                                                        <th className="px-3 py-2">
                                                            Entregados
                                                        </th>
                                                        <th className="px-3 py-2">
                                                            En progreso
                                                        </th>
                                                        <th className="px-3 py-2">
                                                            Sin iniciar
                                                        </th>
                                                        <th className="px-3 py-2">
                                                            Vencidos
                                                        </th>
                                                        <th className="px-3 py-2">
                                                            Por calificar
                                                        </th>
                                                        <th className="px-3 py-2">
                                                            Detalle
                                                        </th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {ejerciciosVisibles.map(
                                                        (ejercicio) => {
                                                            const estaExpandido =
                                                                ejerciciosExpandidos.has(
                                                                    ejercicio.id
                                                                );
                                                            const estudiantesEjercicio =
                                                                obtenerEstudiantesFiltradosEjercicio(
                                                                    ejercicio.id
                                                                );
                                                            return (
                                                                <React.Fragment
                                                                    key={
                                                                        ejercicio.id
                                                                    }
                                                                >
                                                                    <tr className="bg-[#181818]">
                                                                        <td className="rounded-l-xl px-3 py-3">
                                                                            <span className="font-semibold text-white">
                                                                                {
                                                                                    ejercicio.titulo
                                                                                }
                                                                            </span>
                                                                            <span className="mt-1 block text-xs text-gray-500">
                                                                                {
                                                                                    ejercicio.temario
                                                                                }{' '}
                                                                                ·{' '}
                                                                                <span className="uppercase">
                                                                                    {
                                                                                        ejercicio.tipo
                                                                                    }
                                                                                </span>
                                                                            </span>
                                                                            <div className="mt-2 flex flex-wrap items-center gap-2">
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() =>
                                                                                        alternarEjercicioExpandido(
                                                                                            ejercicio.id
                                                                                        )
                                                                                    }
                                                                                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                                                                                        estaExpandido
                                                                                            ? 'bg-[#FF7C02] text-black shadow-sm'
                                                                                            : 'border border-white/20 bg-white/5 text-gray-300 hover:border-white/40 hover:text-white'
                                                                                    }`}
                                                                                >
                                                                                    <span>
                                                                                        {estaExpandido
                                                                                            ? '▲ Ocultar'
                                                                                            : '▼ Ver'}{' '}
                                                                                        estudiantes
                                                                                    </span>
                                                                                    <span
                                                                                        className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                                                                                            estaExpandido
                                                                                                ? 'bg-black/20 text-black'
                                                                                                : 'bg-white/10 text-white'
                                                                                        }`}
                                                                                    >
                                                                                        {
                                                                                            estudiantesEjercicio.length
                                                                                        }
                                                                                    </span>
                                                                                </button>
                                                                            </div>
                                                                        </td>
                                                                        <td className="px-3 py-3 text-[#FF7C02]">
                                                                            {
                                                                                ejercicio.puntos
                                                                            }{' '}
                                                                            pts
                                                                        </td>
                                                                        <td className="px-3 py-3 text-emerald-300">
                                                                            {
                                                                                ejercicio.completados
                                                                            }
                                                                        </td>
                                                                        <td className="px-3 py-3 text-amber-300">
                                                                            {
                                                                                ejercicio.enProgreso
                                                                            }
                                                                        </td>
                                                                        <td className="px-3 py-3 text-gray-400">
                                                                            {
                                                                                ejercicio.sinIniciar
                                                                            }
                                                                        </td>
                                                                        <td className="px-3 py-3 text-red-300">
                                                                            {
                                                                                ejercicio.vencidos
                                                                            }
                                                                        </td>
                                                                        <td className="px-3 py-3 text-sky-300">
                                                                            {
                                                                                ejercicio.pendientesCalificar
                                                                            }
                                                                        </td>
                                                                        <td className="rounded-r-xl px-3 py-3">
                                                                            <Link
                                                                                to={`/grupos/${id}/reporte/ejercicios/${ejercicio.id}?${new URLSearchParams(
                                                                                    {
                                                                                        temario:
                                                                                            temarioActivo,
                                                                                        tipo: tipoActivo,
                                                                                        vista: 'ejercicios',
                                                                                        estado: estadoActivo,
                                                                                        q: busqueda,
                                                                                        fecha: criterioFecha,
                                                                                        desde: fechaDesde,
                                                                                        hasta: fechaHasta,
                                                                                    }
                                                                                ).toString()}`}
                                                                                className="inline-flex rounded-lg bg-[#FF7C02] px-3 py-1.5 text-xs font-semibold text-black hover:brightness-110"
                                                                            >
                                                                                Ver
                                                                                detalle
                                                                            </Link>
                                                                        </td>
                                                                    </tr>
                                                                    {estaExpandido && (
                                                                        <tr className="bg-[#121212]">
                                                                            <td
                                                                                colSpan={8}
                                                                                className="rounded-xl border border-white/10 p-4"
                                                                            >
                                                                                <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2">
                                                                                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#FF9A3D]">
                                                                                        Estudiantes
                                                                                        (
                                                                                        {
                                                                                            estudiantesEjercicio.length
                                                                                        }

                                                                                        )
                                                                                        ·{' '}
                                                                                        {
                                                                                            ejercicio.titulo
                                                                                        }
                                                                                    </h4>
                                                                                    <span className="text-xs text-gray-400">
                                                                                        Filtro
                                                                                        activo:{' '}
                                                                                        {
                                                                                            etiquetaFiltroParaDetalle
                                                                                        }
                                                                                    </span>
                                                                                </div>
                                                                                {estudiantesEjercicio.length ===
                                                                                0 ? (
                                                                                    <p className="py-2 text-center text-xs text-gray-400 italic">
                                                                                        No
                                                                                        hay
                                                                                        estudiantes
                                                                                        que
                                                                                        coincidan
                                                                                        con
                                                                                        los
                                                                                        filtros
                                                                                        seleccionados
                                                                                        para
                                                                                        este
                                                                                        ejercicio.
                                                                                    </p>
                                                                                ) : (
                                                                                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                                                                                        {estudiantesEjercicio.map(
                                                                                            ({
                                                                                                estudiante,
                                                                                                entrega,
                                                                                                estado,
                                                                                            }) => (
                                                                                                <div
                                                                                                    key={
                                                                                                        estudiante.id
                                                                                                    }
                                                                                                    className="flex flex-col justify-between rounded-lg border border-white/10 bg-[#1e1e1e] p-3 text-xs hover:border-[#FF7C02]/40"
                                                                                                >
                                                                                                    <div>
                                                                                                        <div className="flex items-start justify-between gap-2">
                                                                                                            <span className="font-semibold text-white">
                                                                                                                {
                                                                                                                    estudiante.username
                                                                                                                }
                                                                                                            </span>
                                                                                                            <span className="shrink-0 font-mono text-[11px] text-gray-400">
                                                                                                                {
                                                                                                                    estudiante.codigo
                                                                                                                }
                                                                                                            </span>
                                                                                                        </div>
                                                                                                        {estudiante.correo && (
                                                                                                            <span className="mt-0.5 block text-[11px] text-gray-500">
                                                                                                                {
                                                                                                                    estudiante.correo
                                                                                                                }
                                                                                                            </span>
                                                                                                        )}
                                                                                                    </div>
                                                                                                    <div className="mt-3 flex items-center justify-between border-t border-white/5 pt-2 text-[11px]">
                                                                                                        <div className="flex items-center gap-1.5">
                                                                                                            <span
                                                                                                                className={`inline-block h-2 w-2 rounded-full ${
                                                                                                                    estado ===
                                                                                                                    'calificado'
                                                                                                                        ? 'bg-emerald-400'
                                                                                                                        : estado ===
                                                                                                                            'por_calificar'
                                                                                                                          ? 'bg-sky-400'
                                                                                                                          : estado ===
                                                                                                                                  'vencido'
                                                                                                                                ? 'bg-red-400'
                                                                                                                                : estado ===
                                                                                                                              'en_progreso'
                                                                                                                            ? 'bg-amber-400'
                                                                                                                            : 'bg-gray-500'
                                                                                                                }`}
                                                                                                            />
                                                                                                            <span className="font-medium capitalize text-gray-300">
                                                                                                                {estado ===
                                                                                                                'por_calificar'
                                                                                                                    ? 'Por calificar'
                                                                                                                    : estado ===
                                                                                                                        'vencido'
                                                                                                                      ? 'Vencido'
                                                                                                                      : estado ===
                                                                                                                        'sin_iniciar'
                                                                                                                      ? 'Sin iniciar'
                                                                                                                      : estado ===
                                                                                                                          'en_progreso'
                                                                                                                        ? 'En progreso'
                                                                                                                        : estado}
                                                                                                            </span>
                                                                                                        </div>
                                                                                                        {entrega &&
                                                                                                            (entrega.puntos_profesor !==
                                                                                                                null ||
                                                                                                                entrega.puntos !==
                                                                                                                    undefined) && (
                                                                                                                <span className="font-bold text-[#FF9A3D]">
                                                                                                                    {entrega.puntos_profesor ??
                                                                                                                        entrega.puntos}{' '}
                                                                                                                    /{' '}
                                                                                                                    {
                                                                                                                        ejercicio.puntos
                                                                                                                    }{' '}
                                                                                                                    pts
                                                                                                                </span>
                                                                                                            )}
                                                                                                    </div>
                                                                                                    <div className="mt-2.5 flex items-center justify-between pt-1">
                                                                                                        <span className="text-[10px] text-gray-500">
                                                                                                            {entrega?.fecha_completado
                                                                                                                ? `Entregado: ${formatearFechaHora(entrega.fecha_completado)}`
                                                                                                                : entrega?.updatedAt
                                                                                                                  ? `Actividad: ${formatearFechaHora(entrega.updatedAt)}`
                                                                                                                  : 'Sin entregas'}
                                                                                                        </span>
                                                                                                        {/* <Link
                                                                                                    to={`/grupos/${id}/ejercicios/${ejercicio.id}/${ejercicio.tipo === 'pseudocodigo' ? 'pseudocodigo' : 'diagrama'}?revisarEstudiante=${estudiante.id}`}
                                                                                                    className="font-medium text-[#FF7C02] hover:underline"
                                                                                                >
                                                                                                    Ver tablero ➔
                                                                                                </Link> */}
                                                                                                    </div>
                                                                                                </div>
                                                                                            )
                                                                                        )}
                                                                                    </div>
                                                                                )}
                                                                            </td>
                                                                        </tr>
                                                                    )}
                                                                </React.Fragment>
                                                            );
                                                        }
                                                    )}
                                                </tbody>
                                            </table>
                                        </div>
                                        <div className="reporte-tabla-impresion">
                                            <table>
                                                <thead>
                                                    <tr>
                                                        <th>Ejercicio</th>
                                                        <th>Puntaje máx.</th>
                                                        <th>Entregados</th>
                                                        <th>En progreso</th>
                                                        <th>Sin iniciar</th>
                                                        <th>Por calificar</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {ejerciciosVisibles.map(
                                                        (ejercicio) => (
                                                            <tr
                                                                key={
                                                                    ejercicio.id
                                                                }
                                                            >
                                                                <td>
                                                                    {
                                                                        ejercicio.titulo
                                                                    }
                                                                    {' · '}
                                                                    {
                                                                        ejercicio.temario
                                                                    }
                                                                </td>
                                                                <td>
                                                                    {
                                                                        ejercicio.puntos
                                                                    }{' '}
                                                                    pts
                                                                </td>
                                                                <td>
                                                                    {
                                                                        ejercicio.completados
                                                                    }
                                                                </td>
                                                                <td>
                                                                    {
                                                                        ejercicio.enProgreso
                                                                    }
                                                                </td>
                                                                <td>
                                                                    {
                                                                        ejercicio.sinIniciar
                                                                    }
                                                                </td>
                                                                <td>
                                                                    {
                                                                        ejercicio.pendientesCalificar
                                                                    }
                                                                </td>
                                                            </tr>
                                                        )
                                                    )}
                                                </tbody>
                                            </table>
                                        </div>
                                        <div className="reporte-tabla-impresion">
                                            {ejerciciosVisibles.map(
                                                (ejercicio) => {
                                                    const estudiantesEjercicio =
                                                        obtenerEstudiantesFiltradosEjercicio(
                                                            ejercicio.id,
                                                        );
                                                    return (
                                                        <section
                                                            key={ejercicio.id}
                                                        >
                                                            <h2
                                                                style={{
                                                                    margin: '14px 0 6px',
                                                                    fontSize:
                                                                        '12pt',
                                                                }}
                                                            >
                                                                Estudiantes
                                                                filtrados ·{' '}
                                                                {
                                                                    ejercicio.titulo
                                                                }{' '}
                                                                (
                                                                {
                                                                    estudiantesEjercicio.length
                                                                }
                                                                )
                                                            </h2>
                                                            {estudiantesEjercicio.length ===
                                                            0 ? (
                                                                <p>
                                                                    No hay
                                                                    estudiantes
                                                                    que
                                                                    coincidan
                                                                    con los
                                                                    filtros
                                                                    seleccionados.
                                                                </p>
                                                            ) : (
                                                                <table>
                                                                    <thead>
                                                                        <tr>
                                                                            <th>
                                                                                Estudiante
                                                                            </th>
                                                                            <th>
                                                                                Estado
                                                                            </th>
                                                                            <th>
                                                                                Puntaje
                                                                            </th>
                                                                            <th>
                                                                                Entrega
                                                                                /
                                                                                actividad
                                                                            </th>
                                                                        </tr>
                                                                    </thead>
                                                                    <tbody>
                                                                        {estudiantesEjercicio.map(
                                                                            ({
                                                                                estudiante,
                                                                                entrega,
                                                                                estado,
                                                                            }) => {
                                                                                const puntos =
                                                                                    entrega?.puntos_profesor ??
                                                                                    entrega?.puntos;
                                                                                const actividad =
                                                                                    entrega?.fecha_completado ??
                                                                                    entrega?.ultima_actividad ??
                                                                                    null;
                                                                                const etiquetaEstado =
                                                                                    estado ===
                                                                                    'por_calificar'
                                                                                        ? 'Por calificar'
                                                                                        : estado ===
                                                                                            'sin_iniciar'
                                                                                          ? 'Sin iniciar'
                                                                                          : estado ===
                                                                                              'en_progreso'
                                                                                            ? 'En progreso'
                                                                                            : estado ===
                                                                                                'vencido'
                                                                                              ? 'Vencido'
                                                                                              : 'Calificado';
                                                                                return (
                                                                                    <tr
                                                                                        key={
                                                                                            estudiante.id
                                                                                        }
                                                                                    >
                                                                                        <td>
                                                                                            <div>
                                                                                                {
                                                                                                    estudiante.username
                                                                                                }{' '}
                                                                                                (
                                                                                                {
                                                                                                    estudiante.codigo
                                                                                                }
                                                                                                )
                                                                                            </div>
                                                                                            {estudiante.correo && (
                                                                                                <div>
                                                                                                    {
                                                                                                        estudiante.correo
                                                                                                    }
                                                                                                </div>
                                                                                            )}
                                                                                        </td>
                                                                                        <td>
                                                                                            {
                                                                                                etiquetaEstado
                                                                                            }
                                                                                        </td>
                                                                                        <td>
                                                                                            {puntos !==
                                                                                            null &&
                                                                                            puntos !==
                                                                                                undefined
                                                                                                ? `${puntos}/${ejercicio.puntos} pts`
                                                                                                : `—/${ejercicio.puntos} pts`}
                                                                                        </td>
                                                                                        <td>
                                                                                            {actividad
                                                                                                ? formatearFechaHora(
                                                                                                      actividad,
                                                                                                  )
                                                                                                : 'Sin entrega'}
                                                                                        </td>
                                                                                    </tr>
                                                                                );
                                                                            },
                                                                        )}
                                                                    </tbody>
                                                                </table>
                                                            )}
                                                        </section>
                                                    );
                                                },
                                            )}
                                        </div>
                                    </>
                                )}
                                <GraficaBarrasApiladasReporte
                                    titulo="Estudiantes por estado y ejercicio"
                                    filas={filasGraficaEjercicios}
                                />
                                <GraficaPastelReporte
                                    titulo="Distribución general de estudiantes por estado"
                                    filas={filasGraficaEjercicios}
                                />
                            </section>
                        )}
                    </>
                ) : null}
            </main>
        </AppShell>
    );
};

const TarjetaReporte = ({
    titulo,
    valor,
    detalle,
}: {
    titulo: string;
    valor: string;
    detalle: string;
}) => (
    <article className="rounded-2xl border border-white/10 bg-white/5 p-5 shadow-lg">
        <p className="text-sm text-gray-400">{titulo}</p>
        <p className="mt-2 text-3xl font-extrabold text-white">{valor}</p>
        <p className="mt-1 text-xs text-gray-500">{detalle}</p>
    </article>
);

export default ReporteGrupoPage;
