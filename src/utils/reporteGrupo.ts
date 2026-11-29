import type { MetricasProgresoGrupo, ReporteGrupo } from '../types/dominio';

export type EstadoEntregaReporte =
    | 'calificado'
    | 'por_calificar'
    | 'en_progreso'
    | 'sin_iniciar'
    | 'vencido';

export type FiltroEstadoReporte =
    | 'todos'
    | 'resueltos'
    | 'no_resueltos'
    | 'en_progreso'
    | 'sin_iniciar'
    | 'por_calificar'
    | 'calificados'
    | 'vencidos';

export type CriterioFechaReporte =
    | 'creacion'
    | 'limite'
    | 'entrega'
    | 'actividad'
    | 'inscripcion';

export type FilaReporteGrupo = {
    ejercicio: ReporteGrupo['ejercicios'][number];
    estudiante: ReporteGrupo['estudiantes'][number];
    entrega: ReporteGrupo['entregas'][number] | undefined;
    estado: EstadoEntregaReporte;
};

export type MetricasFiltradasReporte = MetricasProgresoGrupo & {
    vencidos: number;
};

export const clasificarEntregaReporte = (
    ejercicio: Pick<FilaReporteGrupo['ejercicio'], 'fecha_limite'>,
    entrega:
        | Pick<
              NonNullable<FilaReporteGrupo['entrega']>,
              | 'completado'
              | 'calificado'
              | 'puntos_profesor'
              | 'estado_tablero'
              | 'ultima_actividad'
          >
        | undefined,
    ahora = new Date(),
): EstadoEntregaReporte => {
    if (entrega?.completado) {
        return entrega.calificado ||
            (entrega.puntos_profesor !== null &&
                entrega.puntos_profesor !== undefined)
            ? 'calificado'
            : 'por_calificar';
    }

    if (ejercicio.fecha_limite) {
        const limite = new Date(`${ejercicio.fecha_limite}T23:59:59.999`);
        if (!Number.isNaN(limite.getTime()) && limite < ahora) {
            return 'vencido';
        }
    }

    return entrega?.estado_tablero?.trim() || entrega?.ultima_actividad
        ? 'en_progreso'
        : 'sin_iniciar';
};

export const fechaEnRangoReporte = (
    valor: string | null,
    desde: string,
    hasta: string,
): boolean => {
    if (!valor) return false;

    const fecha = new Date(valor);
    if (Number.isNaN(fecha.getTime())) return false;

    const limiteDesde = desde ? new Date(`${desde}T00:00:00`) : null;
    const limiteHasta = hasta ? new Date(`${hasta}T23:59:59.999`) : null;
    if (
        (limiteDesde && Number.isNaN(limiteDesde.getTime())) ||
        (limiteHasta && Number.isNaN(limiteHasta.getTime()))
    ) {
        return false;
    }

    return (
        (!limiteDesde || fecha >= limiteDesde) &&
        (!limiteHasta || fecha <= limiteHasta)
    );
};

export const cumpleFiltroFechaEjercicioReporte = (
    ejercicio: Pick<
        FilaReporteGrupo['ejercicio'],
        'createdAt' | 'fecha_limite'
    >,
    criterio: CriterioFechaReporte,
    desde: string,
    hasta: string,
): boolean => {
    if (!desde && !hasta) return true;

    if (criterio === 'creacion') {
        return fechaEnRangoReporte(ejercicio.createdAt, desde, hasta);
    }
    if (criterio === 'limite') {
        const fechaLimite = ejercicio.fecha_limite;
        return Boolean(
            fechaLimite &&
                (!desde || fechaLimite >= desde) &&
                (!hasta || fechaLimite <= hasta),
        );
    }
    return false;
};

export const cumpleFiltroFechaReporte = (
    fila: {
        ejercicio: Pick<
            FilaReporteGrupo['ejercicio'],
            'createdAt' | 'fecha_limite'
        >;
        estudiante: Pick<
            FilaReporteGrupo['estudiante'],
            'fecha_union'
        >;
        entrega:
            | Pick<
                  NonNullable<FilaReporteGrupo['entrega']>,
                  'fecha_completado' | 'ultima_actividad'
              >
            | undefined;
    },
    criterio: CriterioFechaReporte,
    desde: string,
    hasta: string,
): boolean => {
    if (!desde && !hasta) return true;

    switch (criterio) {
        case 'creacion':
        case 'limite':
            return cumpleFiltroFechaEjercicioReporte(
                fila.ejercicio,
                criterio,
                desde,
                hasta,
            );
        case 'entrega':
            return fechaEnRangoReporte(
                fila.entrega?.fecha_completado ?? null,
                desde,
                hasta,
            );
        case 'actividad':
            return fechaEnRangoReporte(
                fila.entrega?.ultima_actividad ??
                    fila.entrega?.fecha_completado ??
                    null,
                desde,
                hasta,
            );
        case 'inscripcion':
            return fechaEnRangoReporte(
                fila.estudiante.fecha_union,
                desde,
                hasta,
            );
    }
};

export const cumpleFiltroEstadoReporte = (
    fila: Pick<FilaReporteGrupo, 'entrega' | 'estado'>,
    filtro: FiltroEstadoReporte,
): boolean => {
    switch (filtro) {
        case 'todos':
            return true;
        case 'resueltos':
            return Boolean(fila.entrega?.completado);
        case 'no_resueltos':
            return !fila.entrega?.completado;
        case 'por_calificar':
            return fila.estado === 'por_calificar';
        case 'calificados':
            return fila.estado === 'calificado';
        case 'en_progreso':
        case 'sin_iniciar':
        case 'vencidos':
            return fila.estado ===
                (filtro === 'vencidos' ? 'vencido' : filtro);
    }
};

export const calcularMetricasFiltradasReporte = (
    filas: Pick<FilaReporteGrupo, 'ejercicio' | 'entrega' | 'estado'>[],
): MetricasFiltradasReporte => {
    const completados = filas.filter(
        ({ entrega }) => entrega?.completado,
    ).length;
    const enProgreso = filas.filter(
        ({ estado }) => estado === 'en_progreso',
    ).length;
    const sinIniciar = filas.filter(
        ({ estado }) => estado === 'sin_iniciar',
    ).length;
    const vencidos = filas.filter(
        ({ estado }) => estado === 'vencido',
    ).length;
    const calificadas = filas.filter(
        ({ estado }) => estado === 'calificado',
    );
    const pendientesCalificar = filas.filter(
        ({ estado }) => estado === 'por_calificar',
    ).length;
    const actividades = filas
        .map(
            ({ entrega }) =>
                entrega?.ultima_actividad ?? entrega?.fecha_completado ?? null,
        )
        .filter((fecha): fecha is string => Boolean(fecha))
        .sort(
            (a, b) => new Date(b).getTime() - new Date(a).getTime(),
        );

    return {
        ejerciciosTotales: filas.length,
        completados,
        enProgreso,
        sinIniciar,
        vencidos,
        calificados: calificadas.length,
        pendientesCalificar,
        puntosCalificados: calificadas.reduce(
            (total, { entrega }) =>
                total + Number(entrega?.puntos_profesor ?? 0),
            0,
        ),
        puntosMaximosCalificados: calificadas.reduce(
            (total, { ejercicio }) => total + Number(ejercicio.puntos),
            0,
        ),
        avancePorcentaje: filas.length
            ? Math.round((completados / filas.length) * 100)
            : 0,
        ultimaActividad: actividades[0] ?? null,
    };
};
