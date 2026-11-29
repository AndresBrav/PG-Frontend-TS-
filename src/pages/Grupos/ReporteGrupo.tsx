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
import { esErrorDeSesion, obtenerMensajeError } from '../../api/http';
import { obtenerReporteGrupo } from '../../api/reportesApi';
import { TokenContext } from '../../Context/TokenContext';
import { UsuarioContext } from '../../Context/UsuarioContext';
import useCerrarSesion from '../../hooks/useCerrarSesion';
import type { MetricasProgresoGrupo, ReporteGrupo } from '../../types/dominio';
import { formatearFechaHora, formatearNumero } from '../../utils/fechas';
import { imprimirSeccionReporte } from '../../utils/imprimirReporte';

const METRICAS_VACIAS: MetricasProgresoGrupo = {
    ejerciciosTotales: 0,
    completados: 0,
    enProgreso: 0,
    sinIniciar: 0,
    calificados: 0,
    pendientesCalificar: 0,
    puntosCalificados: 0,
    puntosMaximosCalificados: 0,
    avancePorcentaje: 0,
    ultimaActividad: null,
};

type EstadoReporte =
    | 'todos'
    | 'resueltos'
    | 'no_resueltos'
    | 'en_progreso'
    | 'sin_iniciar'
    | 'por_calificar'
    | 'calificados'
    | 'vencidos';

type CriterioFecha =
    | 'creacion'
    | 'limite'
    | 'entrega'
    | 'actividad'
    | 'inscripcion';

type EstadoGraficaReporte =
    | 'calificado'
    | 'por_calificar'
    | 'en_progreso'
    | 'sin_iniciar'
    | 'vencido';

type FilaGraficaReporte = {
    id: number;
    etiqueta: string;
    conteos: Record<EstadoGraficaReporte, number>;
};

const ESTADOS_GRAFICA_REPORTE: {
    estado: EstadoGraficaReporte;
    etiqueta: string;
    color: string;
}[] = [
    { estado: 'calificado', etiqueta: 'Calificado', color: '#34d399' },
    { estado: 'por_calificar', etiqueta: 'Por calificar', color: '#38bdf8' },
    { estado: 'en_progreso', etiqueta: 'En progreso', color: '#fbbf24' },
    { estado: 'sin_iniciar', etiqueta: 'Sin iniciar', color: '#9ca3af' },
    { estado: 'vencido', etiqueta: 'Vencido', color: '#f87171' },
];

const crearConteosEstado = (
    estados: EstadoGraficaReporte[],
): Record<EstadoGraficaReporte, number> => {
    const conteos: Record<EstadoGraficaReporte, number> = {
        calificado: 0,
        por_calificar: 0,
        en_progreso: 0,
        sin_iniciar: 0,
        vencido: 0,
    };
    estados.forEach((estado) => {
        conteos[estado] += 1;
    });
    return conteos;
};

const GraficaBarrasApiladasReporte = ({
    titulo,
    filas,
}: {
    titulo: string;
    filas: FilaGraficaReporte[];
}) => {
    const totalPorFila = (fila: FilaGraficaReporte) =>
        Object.values(fila.conteos).reduce((total, cantidad) => total + cantidad, 0);
    const maximo = Math.max(0, ...filas.map(totalPorFila));

    return (
        <section className="mt-8 rounded-xl border border-white/10 p-4 text-gray-200">
            <h2 className="mb-4 text-lg font-bold text-white">{titulo}</h2>
            {filas.length === 0 || maximo === 0 ? (
                <p className="text-sm text-gray-400">
                    No hay datos para graficar con los filtros seleccionados.
                </p>
            ) : (
                <>
                    <div className="reporte-grafica-contenedor overflow-x-auto">
                        <svg
                            className="reporte-grafica-svg"
                            role="img"
                            aria-label={`${titulo}. Cantidad por estado para cada elemento filtrado.`}
                            viewBox={`0 0 1000 ${62 + filas.length * 34}`}
                            style={{
                                display: 'block',
                                width: '100%',
                                minWidth: '760px',
                                height: 'auto',
                            }}
                        >
                            <title>{titulo}</title>
                            <desc>
                                Barras horizontales apiladas por estado; cada
                                barra representa un elemento filtrado.
                            </desc>
                            {Array.from(
                                new Set([
                                    0,
                                    Math.round(maximo * 0.25),
                                    Math.round(maximo * 0.5),
                                    Math.round(maximo * 0.75),
                                    maximo,
                                ]),
                            )
                                .sort((a, b) => a - b)
                                .map((marca) => {
                                    const x = 310 + (marca / maximo) * 600;
                                    return (
                                        <g key={marca}>
                                            <line
                                                x1={x}
                                                x2={x}
                                                y1={30}
                                                y2={52 + filas.length * 34}
                                                stroke="#9ca3af"
                                                strokeDasharray="3 4"
                                                opacity="0.4"
                                            />
                                            <text
                                                x={x}
                                                y={22}
                                                fill="currentColor"
                                                fontSize="12"
                                                textAnchor="middle"
                                            >
                                                {marca}
                                            </text>
                                        </g>
                                    );
                                })}
                            {filas.map((fila, indice) => {
                                const y = 38 + indice * 34;
                                const total = totalPorFila(fila);
                                const etiqueta =
                                    fila.etiqueta.length > 36
                                        ? `${fila.etiqueta.slice(0, 33)}...`
                                        : fila.etiqueta;
                                let x = 310;

                                return (
                                    <g key={fila.id}>
                                        <title>
                                            {fila.etiqueta}: {total} en total
                                        </title>
                                        <text
                                            x={0}
                                            y={y + 14}
                                            fill="currentColor"
                                            fontSize="13"
                                        >
                                            {etiqueta}
                                        </text>
                                        <rect
                                            x={310}
                                            y={y}
                                            width={600}
                                            height={18}
                                            fill="#9ca3af"
                                            opacity="0.12"
                                        />
                                        {ESTADOS_GRAFICA_REPORTE.map(
                                            ({ estado, etiqueta: nombre, color }) => {
                                                const cantidad =
                                                    fila.conteos[estado];
                                                const ancho =
                                                    (cantidad / maximo) * 600;
                                                const inicio = x;
                                                x += ancho;
                                                return cantidad > 0 ? (
                                                    <rect
                                                        key={estado}
                                                        x={inicio}
                                                        y={y}
                                                        width={ancho}
                                                        height={18}
                                                        fill={color}
                                                    >
                                                        <title>
                                                            {nombre}: {cantidad}
                                                        </title>
                                                    </rect>
                                                ) : null;
                                            },
                                        )}
                                        <text
                                            x={928}
                                            y={y + 14}
                                            fill="currentColor"
                                            fontSize="12"
                                        >
                                            {total}
                                        </text>
                                    </g>
                                );
                            })}
                        </svg>
                    </div>
                    <div
                        className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs"
                        aria-label="Leyenda de estados"
                    >
                        {ESTADOS_GRAFICA_REPORTE.map(
                            ({ estado, etiqueta, color }) => (
                                <span
                                    key={estado}
                                    className="inline-flex items-center gap-2"
                                >
                                    <span
                                        aria-hidden="true"
                                        className="h-3 w-3 rounded-sm"
                                        style={{ backgroundColor: color }}
                                    />
                                    {etiqueta}
                                </span>
                            ),
                        )}
                    </div>
                </>
            )}
        </section>
    );
};

const inicioDia = (fecha: string) => {
    if (!fecha) return null;
    const valor = new Date(`${fecha}T00:00:00`);
    return Number.isNaN(valor.getTime()) ? null : valor;
};

const finDia = (fecha: string) => {
    if (!fecha) return null;
    const valor = new Date(`${fecha}T23:59:59`);
    return Number.isNaN(valor.getTime()) ? null : valor;
};

const fechaEnRango = (valor: string | null, desde: string, hasta: string) => {
    if (!valor) return false;
    if (!desde && !hasta) return true;
    const fecha = new Date(valor);
    if (Number.isNaN(fecha.getTime())) return false;
    const limiteDesde = inicioDia(desde);
    const limiteHasta = finDia(hasta);
    return (
        (!limiteDesde || fecha >= limiteDesde) &&
        (!limiteHasta || fecha <= limiteHasta)
    );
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
                    setTemarioActivo('todos');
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

    const ejerciciosVisibles = useMemo(() => {
        if (!reporte) return [];
        const entregas = reporte.entregas ?? [];
        const estudiantes = reporte.estudiantes;
        const hoy = new Date();
        hoy.setHours(23, 59, 59, 999);

        return reporte.ejercicios.filter((ejercicio) => {
            if (
                temarioActivo !== 'todos' &&
                ejercicio.temario_id !== Number(temarioActivo)
            ) {
                return false;
            }
            if (tipoActivo !== 'todos' && ejercicio.tipo !== tipoActivo) {
                return false;
            }

            if (
                vistaActiva === 'ejercicios' &&
                busqueda.trim() &&
                !ejercicio.titulo
                    .toLowerCase()
                    .includes(busqueda.trim().toLowerCase())
            ) {
                return false;
            }

            if (estadoActivo === 'resueltos' && ejercicio.completados === 0) {
                return false;
            }
            if (
                estadoActivo === 'no_resueltos' &&
                ejercicio.sinIniciar + ejercicio.enProgreso === 0
            ) {
                return false;
            }
            if (estadoActivo === 'en_progreso' && ejercicio.enProgreso === 0) {
                return false;
            }
            if (estadoActivo === 'sin_iniciar' && ejercicio.sinIniciar === 0) {
                return false;
            }
            if (
                estadoActivo === 'por_calificar' &&
                ejercicio.pendientesCalificar === 0
            ) {
                return false;
            }
            if (estadoActivo === 'calificados' && ejercicio.calificados === 0) {
                return false;
            }
            if (estadoActivo === 'vencidos') {
                if (!ejercicio.fecha_limite) return false;
                const limite = new Date(`${ejercicio.fecha_limite}T23:59:59`);
                if (limite >= hoy) return false;
            }

            if (!fechaDesde && !fechaHasta) return true;
            if (criterioFecha === 'creacion') {
                return fechaEnRango(
                    ejercicio.createdAt,
                    fechaDesde,
                    fechaHasta
                );
            }
            if (criterioFecha === 'limite') {
                return ejercicio.fecha_limite
                    ? fechaEnRango(
                          `${ejercicio.fecha_limite}T23:59:59`,
                          fechaDesde,
                          fechaHasta
                      )
                    : false;
            }
            if (criterioFecha === 'entrega') {
                return entregas.some(
                    (entrega) =>
                        entrega.ejercicio_id === ejercicio.id &&
                        entrega.completado &&
                        fechaEnRango(
                            entrega.fecha_completado,
                            fechaDesde,
                            fechaHasta
                        )
                );
            }
            if (criterioFecha === 'actividad') {
                return entregas.some(
                    (entrega) =>
                        entrega.ejercicio_id === ejercicio.id &&
                        fechaEnRango(
                            entrega.ultima_actividad,
                            fechaDesde,
                            fechaHasta
                        )
                );
            }
            const inscripcionesEnRango = estudiantes.some(
                (estudiante) =>
                    fechaEnRango(
                        estudiante.fecha_union,
                        fechaDesde,
                        fechaHasta
                    ) &&
                    entregas.some(
                        (entrega) =>
                            entrega.usuario_id === estudiante.id &&
                            entrega.ejercicio_id === ejercicio.id
                    )
            );
            return inscripcionesEnRango;
        });
    }, [
        reporte,
        temarioActivo,
        tipoActivo,
        estadoActivo,
        criterioFecha,
        fechaDesde,
        fechaHasta,
        vistaActiva,
        busqueda,
    ]);

    const estudiantesVisibles = useMemo(() => {
        const hoy = new Date();
        hoy.setHours(23, 59, 59, 999);

        return (reporte?.estudiantes ?? [])
            .map((estudiante) => ({
                ...estudiante,
                metricas:
                    temarioActivo === 'todos'
                        ? estudiante
                        : (estudiante.porTemario.find(
                              (temario) =>
                                  temario.temario_id === Number(temarioActivo)
                          ) ?? METRICAS_VACIAS),
            }))
            .filter((estudiante) => {
                const texto =
                    `${estudiante.username} ${estudiante.codigo}`.toLowerCase();
                if (
                    vistaActiva === 'estudiantes' &&
                    busqueda.trim() &&
                    !texto.includes(busqueda.trim().toLowerCase())
                ) {
                    return false;
                }
                if (
                    estadoActivo === 'resueltos' &&
                    estudiante.metricas.completados === 0
                ) {
                    return false;
                }
                if (
                    estadoActivo === 'no_resueltos' &&
                    estudiante.metricas.completados ===
                        estudiante.metricas.ejerciciosTotales
                ) {
                    return false;
                }
                if (
                    estadoActivo === 'en_progreso' &&
                    estudiante.metricas.enProgreso === 0
                ) {
                    return false;
                }
                if (
                    estadoActivo === 'sin_iniciar' &&
                    estudiante.metricas.sinIniciar === 0
                ) {
                    return false;
                }
                if (
                    estadoActivo === 'por_calificar' &&
                    estudiante.metricas.pendientesCalificar === 0
                ) {
                    return false;
                }
                if (
                    estadoActivo === 'calificados' &&
                    estudiante.metricas.calificados === 0
                ) {
                    return false;
                }
                if (estadoActivo === 'vencidos') {
                    const tieneVencido = ejerciciosVisibles.some(
                        (ejercicio) => {
                            if (!ejercicio.fecha_limite) return false;
                            const limite = new Date(
                                `${ejercicio.fecha_limite}T23:59:59`
                            );
                            if (limite >= hoy) return false;
                            const entrega = (reporte?.entregas ?? []).find(
                                (item) =>
                                    item.usuario_id === estudiante.id &&
                                    item.ejercicio_id === ejercicio.id
                            );
                            return !entrega?.completado;
                        }
                    );
                    if (!tieneVencido) return false;
                }

                if (!fechaDesde && !fechaHasta) return true;
                if (criterioFecha === 'inscripcion') {
                    return fechaEnRango(
                        estudiante.fecha_union,
                        fechaDesde,
                        fechaHasta
                    );
                }
                const entregasEstudiante = (reporte?.entregas ?? []).filter(
                    (entrega) => entrega.usuario_id === estudiante.id
                );
                if (criterioFecha === 'entrega') {
                    return entregasEstudiante.some(
                        (entrega) =>
                            entrega.completado &&
                            fechaEnRango(
                                entrega.fecha_completado,
                                fechaDesde,
                                fechaHasta
                            )
                    );
                }
                if (criterioFecha === 'actividad') {
                    return entregasEstudiante.some((entrega) =>
                        fechaEnRango(
                            entrega.ultima_actividad,
                            fechaDesde,
                            fechaHasta
                        )
                    );
                }
                if (criterioFecha === 'creacion') {
                    return ejerciciosVisibles.some((ejercicio) =>
                        fechaEnRango(
                            ejercicio.createdAt,
                            fechaDesde,
                            fechaHasta
                        )
                    );
                }
                return ejerciciosVisibles.some(
                    (ejercicio) =>
                        ejercicio.fecha_limite &&
                        fechaEnRango(
                            `${ejercicio.fecha_limite}T23:59:59`,
                            fechaDesde,
                            fechaHasta
                        )
                );
            });
    }, [
        reporte,
        temarioActivo,
        busqueda,
        estadoActivo,
        criterioFecha,
        fechaDesde,
        fechaHasta,
        ejerciciosVisibles,
        vistaActiva,
    ]);

    const resumenVisible = useMemo(() => {
        const completados = estudiantesVisibles.reduce(
            (total, estudiante) => total + estudiante.metricas.completados,
            0
        );
        const enProgreso = estudiantesVisibles.reduce(
            (total, estudiante) => total + estudiante.metricas.enProgreso,
            0
        );
        const pendientesCalificar = estudiantesVisibles.reduce(
            (total, estudiante) =>
                total + estudiante.metricas.pendientesCalificar,
            0
        );
        const tareasPosibles = estudiantesVisibles.reduce(
            (total, estudiante) =>
                total +
                ejerciciosVisibles.filter(
                    (ejercicio) =>
                        ejercicio.asignacion !== 'seleccionados' ||
                        ejercicio.estudiantes_asignados_ids.includes(
                            estudiante.id
                        )
                ).length,
            0
        );

        const sinIniciar = Math.max(
            0,
            tareasPosibles - completados - enProgreso
        );

        return {
            completados,
            pendientesCalificar,
            avancePorcentaje: tareasPosibles
                ? Math.round((completados / tareasPosibles) * 100)
                : 0,
            enProgreso,
            sinIniciar,
        };
    }, [estudiantesVisibles, ejerciciosVisibles]);

    const cumpleFiltroItem = useCallback((
        ejercicio: ReporteGrupo['ejercicios'][0],
        estudiante: ReporteGrupo['estudiantes'][0],
        entrega: ReporteGrupo['entregas'][0] | undefined
    ) => {
        if (
            ejercicio.asignacion === 'seleccionados' &&
            !ejercicio.estudiantes_asignados_ids?.includes(estudiante.id)
        ) {
            return false;
        }

        if (
            temarioActivo !== 'todos' &&
            ejercicio.temario_id !== Number(temarioActivo)
        ) {
            return false;
        }

        if (tipoActivo !== 'todos' && ejercicio.tipo !== tipoActivo) {
            return false;
        }

        const hoy = new Date();
        const completado = Boolean(entrega?.completado);
        const enProgreso = Boolean(
            entrega && !entrega.completado && entrega.estado_tablero
        );
        const sinIniciar =
            !entrega || (!entrega.completado && !entrega.estado_tablero);
        const calificado = Boolean(
            entrega?.calificado ||
            (entrega?.puntos_profesor !== null &&
                entrega?.puntos_profesor !== undefined)
        );
        const porCalificar = completado && !calificado;

        let esVencido = false;
        if (ejercicio.fecha_limite) {
            const limite = new Date(`${ejercicio.fecha_limite}T23:59:59`);
            esVencido = limite < hoy && !completado;
        }

        if (estadoActivo === 'resueltos' && !completado) return false;
        if (estadoActivo === 'no_resueltos' && completado) return false;
        if (estadoActivo === 'en_progreso' && !enProgreso) return false;
        if (estadoActivo === 'sin_iniciar' && !sinIniciar) return false;
        if (estadoActivo === 'por_calificar' && !porCalificar) return false;
        if (estadoActivo === 'calificados' && !calificado) return false;
        if (estadoActivo === 'vencidos' && !esVencido) return false;

        if (fechaDesde || fechaHasta) {
            if (criterioFecha === 'creacion') {
                if (!fechaEnRango(ejercicio.createdAt, fechaDesde, fechaHasta))
                    return false;
            } else if (criterioFecha === 'limite') {
                if (!ejercicio.fecha_limite) return false;
                if (
                    !fechaEnRango(
                        `${ejercicio.fecha_limite}T23:59:59`,
                        fechaDesde,
                        fechaHasta
                    )
                )
                    return false;
            } else if (criterioFecha === 'entrega') {
                if (!entrega?.fecha_completado) return false;
                if (
                    !fechaEnRango(
                        entrega.fecha_completado,
                        fechaDesde,
                        fechaHasta
                    )
                )
                    return false;
            } else if (criterioFecha === 'actividad') {
                if (!entrega?.ultima_actividad && !entrega?.updatedAt)
                    return false;
                const fAct = entrega.ultima_actividad || entrega.updatedAt;
                if (!fechaEnRango(fAct, fechaDesde, fechaHasta)) return false;
            } else if (criterioFecha === 'inscripcion') {
                if (
                    !fechaEnRango(
                        estudiante.fecha_union,
                        fechaDesde,
                        fechaHasta
                    )
                )
                    return false;
            }
        }

        return true;
    }, [
        temarioActivo,
        tipoActivo,
        estadoActivo,
        fechaDesde,
        fechaHasta,
        criterioFecha,
    ]);

    const obtenerEjerciciosFiltradosEstudiante = useCallback((estudianteId: number) => {
        if (!reporte) return [];
        const estudiante = reporte.estudiantes.find(
            (e) => e.id === estudianteId
        );
        if (!estudiante) return [];

        return reporte.ejercicios
            .map((ejercicio) => {
                const entrega = (reporte.entregas ?? []).find(
                    (item) =>
                        item.usuario_id === estudianteId &&
                        item.ejercicio_id === ejercicio.id
                );
                return { ejercicio, entrega };
            })
            .filter(({ ejercicio, entrega }) =>
                cumpleFiltroItem(ejercicio, estudiante, entrega)
            )
            .map(({ ejercicio, entrega }) => {
                let estadoItem:
                    | 'calificado'
                    | 'por_calificar'
                    | 'en_progreso'
                    | 'sin_iniciar'
                    | 'vencido' = 'sin_iniciar';
                const esCalificado = Boolean(
                    entrega?.calificado ||
                    (entrega?.puntos_profesor !== null &&
                        entrega?.puntos_profesor !== undefined)
                );
                if (entrega?.completado) {
                    estadoItem = esCalificado ? 'calificado' : 'por_calificar';
                } else if (
                    entrega &&
                    (entrega.estado_tablero || esCalificado)
                ) {
                    estadoItem = esCalificado ? 'calificado' : 'en_progreso';
                } else if (ejercicio.fecha_limite) {
                    const limite = new Date(
                        `${ejercicio.fecha_limite}T23:59:59`
                    );
                    if (limite < new Date()) {
                        estadoItem = 'vencido';
                    }
                }
                return { ejercicio, entrega, estado: estadoItem };
            });
    }, [reporte, cumpleFiltroItem]);

    const obtenerEstudiantesFiltradosEjercicio = useCallback((ejercicioId: number) => {
        if (!reporte) return [];
        const ejercicio = reporte.ejercicios.find((e) => e.id === ejercicioId);
        if (!ejercicio) return [];

        return reporte.estudiantes
            .map((estudiante) => {
                const entrega = (reporte.entregas ?? []).find(
                    (item) =>
                        item.usuario_id === estudiante.id &&
                        item.ejercicio_id === ejercicioId
                );
                return { estudiante, entrega };
            })
            .filter(({ estudiante, entrega }) =>
                cumpleFiltroItem(ejercicio, estudiante, entrega)
            )
            .map(({ estudiante, entrega }) => {
                let estadoItem:
                    | 'calificado'
                    | 'por_calificar'
                    | 'en_progreso'
                    | 'sin_iniciar'
                    | 'vencido' = 'sin_iniciar';
                const esCalificado = Boolean(
                    entrega?.calificado ||
                    (entrega?.puntos_profesor !== null &&
                        entrega?.puntos_profesor !== undefined)
                );
                if (entrega?.completado) {
                    estadoItem = esCalificado ? 'calificado' : 'por_calificar';
                } else if (
                    entrega &&
                    (entrega.estado_tablero || esCalificado)
                ) {
                    estadoItem = esCalificado ? 'calificado' : 'en_progreso';
                } else if (ejercicio.fecha_limite) {
                    const limite = new Date(
                        `${ejercicio.fecha_limite}T23:59:59`
                    );
                    if (limite < new Date()) {
                        estadoItem = 'vencido';
                    }
                }
                return { estudiante, entrega, estado: estadoItem };
            });
    }, [reporte, cumpleFiltroItem]);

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
                return 'Ejercicios vencidos sin entregar';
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

                        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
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
                                        iniciar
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
                                        iniciar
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
                                            <table className="w-full min-w-[900px] border-separate border-spacing-y-2 text-left text-sm">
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
                                                                                colSpan={
                                                                                    7
                                                                                }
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
