export type EstadoGraficaReporte =
    | 'calificado'
    | 'por_calificar'
    | 'en_progreso'
    | 'sin_iniciar'
    | 'vencido';

export type FilaGraficaReporte = {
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

export const crearConteosEstado = (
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
        Object.values(fila.conteos).reduce(
            (total, cantidad) => total + cantidad,
            0,
        );
    const maximo = Math.max(0, ...filas.map(totalPorFila));
    const altoSvg = 62 + filas.length * 34;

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
                            viewBox={`0 0 1000 ${altoSvg}`}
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
                                            ({
                                                estado,
                                                etiqueta: nombre,
                                                color,
                                            }) => {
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

const crearRutaSectorPastel = (
    anguloInicial: number,
    anguloFinal: number,
) => {
    const centro = 110;
    const radio = 90;
    const aRadianes = (angulo: number) => (angulo * Math.PI) / 180;
    const xInicio = centro + radio * Math.cos(aRadianes(anguloInicial));
    const yInicio = centro + radio * Math.sin(aRadianes(anguloInicial));
    const xFinal = centro + radio * Math.cos(aRadianes(anguloFinal));
    const yFinal = centro + radio * Math.sin(aRadianes(anguloFinal));
    const arcoGrande = anguloFinal - anguloInicial > 180 ? 1 : 0;

    return `M ${centro} ${centro} L ${xInicio} ${yInicio} A ${radio} ${radio} 0 ${arcoGrande} 1 ${xFinal} ${yFinal} Z`;
};

export const GraficaPastelReporte = ({
    titulo,
    filas,
}: {
    titulo: string;
    filas: FilaGraficaReporte[];
}) => {
    const conteos = filas.reduce(
        (acumulados, fila) => {
            ESTADOS_GRAFICA_REPORTE.forEach(({ estado }) => {
                acumulados[estado] += fila.conteos[estado];
            });
            return acumulados;
        },
        crearConteosEstado([]),
    );
    const total = Object.values(conteos).reduce(
        (suma, cantidad) => suma + cantidad,
        0,
    );
    let anguloActual = -90;

    return (
        <section className="reporte-pastel-reporte mt-8 rounded-xl border border-white/10 p-4 text-gray-200">
            <h2 className="mb-4 text-lg font-bold text-white">{titulo}</h2>
            {total === 0 ? (
                <p className="text-sm text-gray-400">
                    No hay datos para graficar con los filtros seleccionados.
                </p>
            ) : (
                <div className="flex flex-wrap items-center gap-6">
                    <svg
                        className="reporte-pastel-svg"
                        role="img"
                        aria-label={`${titulo}. Distribución de ${total} registros por estado.`}
                        viewBox="0 0 220 220"
                        width="220"
                        height="220"
                    >
                        <title>{titulo}</title>
                        <desc>
                            Gráfico circular con la distribución general de
                            registros por estado.
                        </desc>
                        {ESTADOS_GRAFICA_REPORTE.map(
                            ({ estado, etiqueta, color }) => {
                                const cantidad = conteos[estado];
                                if (cantidad === 0) return null;

                                const anguloInicial = anguloActual;
                                const anguloFinal =
                                    anguloInicial + (cantidad / total) * 360;
                                anguloActual = anguloFinal;

                                return cantidad === total ? (
                                    <circle
                                        key={estado}
                                        cx="110"
                                        cy="110"
                                        r="90"
                                        fill={color}
                                        stroke="white"
                                        strokeWidth="1.5"
                                    >
                                        <title>
                                            {etiqueta}: {cantidad} (100%)
                                        </title>
                                    </circle>
                                ) : (
                                    <path
                                        key={estado}
                                        d={crearRutaSectorPastel(
                                            anguloInicial,
                                            anguloFinal,
                                        )}
                                        fill={color}
                                        stroke="white"
                                        strokeWidth="1.5"
                                    >
                                        <title>
                                            {etiqueta}: {cantidad} (
                                            {((cantidad / total) * 100).toFixed(
                                                1,
                                            )}
                                            %)
                                        </title>
                                    </path>
                                );
                            },
                        )}
                    </svg>
                    <ul
                        className="grid gap-2 text-sm"
                        aria-label="Detalle de la distribución por estado"
                    >
                        {ESTADOS_GRAFICA_REPORTE.map(
                            ({ estado, etiqueta, color }) => {
                                const cantidad = conteos[estado];
                                const porcentaje = (cantidad / total) * 100;
                                return (
                                    <li
                                        key={estado}
                                        className="inline-flex items-center gap-2"
                                    >
                                        <span
                                            aria-hidden="true"
                                            className="h-3 w-3 shrink-0 rounded-sm"
                                            style={{
                                                backgroundColor: color,
                                            }}
                                        />
                                        <span>
                                            {etiqueta}: {cantidad} (
                                            {porcentaje.toFixed(1)}%)
                                        </span>
                                    </li>
                                );
                            },
                        )}
                    </ul>
                </div>
            )}
        </section>
    );
};

export default GraficaBarrasApiladasReporte;
