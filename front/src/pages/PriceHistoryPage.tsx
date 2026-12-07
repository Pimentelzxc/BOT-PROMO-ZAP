import { useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartNoAxesCombined, ShieldCheck } from 'lucide-react';
import type { PageProps } from '../App';
import { api, dateTime, money, stores } from '../lib';
import { Empty, Loading } from '../components';
import { navigateRadar, paymentLabel, radarParams, type RadarResult } from '../radar';
import { Heading, ErrorNotice } from './page-ui';
const colors = ['#c084fc', '#34d399', '#60a5fa', '#fbbf24', '#fb7185', '#22d3ee'];
const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
export default function PriceHistoryPage(props: PageProps) {
  const [matches, setMatches] = useState<RadarResult[]>([]);
  const [match, setMatch] = useState(radarParams().get('match') || '');
  const [days, setDays] = useState(30);
  const [key, setKey] = useState('');
  const [compare, setCompare] = useState(true);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const requestedMatch = radarParams().get('match') || '';
  useEffect(() => {
    if (requestedMatch) {
      setMatch(requestedMatch);
      setKey('');
    }
  }, [requestedMatch]);
  useEffect(() => {
    if (!props.authenticated) {
      setMatches([]);
      setData(null);
      return;
    }
    let active = true;
    api('/radar/results?page_size=100&include_inactive=true&sort=recent')
      .then((result) => {
        if (active) {
          setMatches(result.items);
          if (!match && result.items[0]) setMatch(result.items[0].id);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [props.authenticated, props.refresh]);
  useEffect(() => {
    if (!props.authenticated || !match) {
      setData(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    api(
      `/radar/history?${new URLSearchParams({ match_id: match, days: String(days), compare: String(compare), ...(key ? { payment_key: key } : {}) })}`,
    )
      .then((result) => {
        if (active) setData(result);
      })
      .catch((e) => {
        if (active) {
          setError(e.message);
          setData(null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [props.authenticated, props.refresh, match, days, key, compare]);
  const selected = matches.find((row) => row.id === match);
  const series = data?.series || [];
  const stats = data?.stats || [];
  const chart = useMemo(() => {
    if (!series.length) return [];
    const dates = series.map((row: any) => row.day).sort();
    const first = dates[0];
    const last = dates.at(-1);
    const result = [];
    for (
      let date = new Date(first + 'T12:00:00Z');
      date.toISOString().slice(0, 10) <= last;
      date.setUTCDate(date.getUTCDate() + 1)
    ) {
      const day = date.toISOString().slice(0, 10);
      const point: any = { day };
      for (const row of series.filter((row: any) => row.day === day))
        point[row.discovered_offer_id] = Number(row.last_price);
      result.push(point);
    }
    return result;
  }, [series]);
  return (
    <>
      <Heading
        eyebrow="VORKA RADAR · MEMÓRIA DE PREÇOS"
        title="Histórico de Preços"
        description="Valores observados, agregados por dia. Cada pagamento e variante tem seu próprio histórico."
        action={
          <button className="button" onClick={() => navigateRadar('radar')}>
            <ChartNoAxesCombined size={16} />
            Abrir Radar
          </button>
        }
      />
      <section className="panel radar-chart-filters">
        <label>
          Produto monitorado
          <select
            value={match}
            onChange={(e) => {
              setMatch(e.target.value);
              setKey('');
            }}
          >
            <option value="">Selecione uma correspondência</option>
            {matches.map((row) => (
              <option key={row.id} value={row.id}>
                {row.monitor_name} · {stores[row.offer.store_slug]} · {row.offer.title}
              </option>
            ))}
            {match && !selected && <option value={match}>Correspondência selecionada</option>}
          </select>
          <small>
            Até 100 correspondências recentes. Abra outras diretamente no card do Radar.
          </small>
        </label>
        <label>
          Pagamento e versão observada
          <select value={key || data?.history_key || ''} onChange={(e) => setKey(e.target.value)}>
            <option value="">Modalidade atual</option>
            {(data?.options || []).map((option: any, index: number) => (
              <option key={option.payment_key} value={option.payment_key}>
                {paymentLabel(option)} ·{' '}
                {option.item_condition === 'new'
                  ? 'Novo'
                  : option.item_condition === 'used'
                    ? 'Usado'
                    : 'Condição desconhecida'}
                {option.coupon_code ? ` · cupom ${option.coupon_code}` : ''} ·{' '}
                {option.observed_title} · registro {index + 1}
              </option>
            ))}
          </select>
        </label>
        <div className="radar-periods" aria-label="Período do histórico">
          {[7, 15, 30, 90].map((period) => (
            <button
              key={period}
              className={days === period ? 'active' : ''}
              onClick={() => setDays(period)}
            >
              {period} dias
            </button>
          ))}
        </div>
        <label className="checkbox-label">
          <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />
          Incluir lojas com equivalência confirmada
        </label>
      </section>
      <ErrorNotice message={error} />
      {loading ? (
        <Loading />
      ) : series.length ? (
        <>
          <div className="radar-history-stats">
            {stats.map((stat: any, index: number) => (
              <section className="panel" key={stat.discovered_offer_id}>
                <h3>
                  <span style={{ color: colors[index % colors.length] }}>●</span>{' '}
                  {stores[stat.store_slug]}
                </h3>
                <div>
                  <span>
                    Menor<strong>{money(stat.min_price)}</strong>
                  </span>
                  <span>
                    Maior<strong>{money(stat.max_price)}</strong>
                  </span>
                  <span>
                    Média observada<strong>{money(stat.average_price)}</strong>
                  </span>
                  <span>
                    Último<strong>{money(stat.latest_price)}</strong>
                  </span>
                </div>
                <small>
                  {stat.samples} verificações · {dateTime(stat.last_checked_at)}
                </small>
              </section>
            ))}
          </div>
          <section className="panel radar-chart-panel">
            <div className="panel-heading">
              <div>
                <h2>Evolução do preço</h2>
                <p>Último preço verificado em cada dia · {days} dias · horário de Brasília</p>
              </div>
            </div>
            <div
              className="radar-chart"
              role="img"
              aria-label={`Gráfico de preços observados em ${days} dias`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chart} margin={{ top: 12, right: 20, bottom: 8, left: 8 }}>
                  <CartesianGrid stroke="#292534" strokeDasharray="4 5" vertical={false} />
                  <XAxis
                    dataKey="day"
                    tickFormatter={shortDay}
                    stroke="#8f889e"
                    tickLine={false}
                    axisLine={false}
                    minTickGap={20}
                  />
                  <YAxis
                    tickFormatter={(value) => Number(value).toLocaleString('pt-BR')}
                    width={70}
                    stroke="#8f889e"
                    tickLine={false}
                    axisLine={false}
                    domain={['auto', 'auto']}
                  />
                  <Tooltip
                    formatter={(value: any, name: any) => [money(value), name]}
                    labelFormatter={(label: any) => shortDay(String(label))}
                    contentStyle={{
                      background: '#17141f',
                      border: '1px solid #393044',
                      borderRadius: 12,
                      color: '#f5f3ff',
                    }}
                  />
                  <Legend />
                  {stats.map((stat: any, index: number) => (
                    <Line
                      key={stat.discovered_offer_id}
                      type="linear"
                      dataKey={stat.discovered_offer_id}
                      name={`${stores[stat.store_slug]} · ${index + 1}`}
                      stroke={colors[index % colors.length]}
                      strokeWidth={2.5}
                      dot={{ r: 3 }}
                      activeDot={{ r: 6 }}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="radar-table-note">
              <ShieldCheck size={15} />
              Dias sem coleta ficam sem ponto. A média pondera todas as verificações reais; o
              gráfico mostra o último valor diário.
            </p>
          </section>
          <section className="panel radar-table-scroll">
            <table className="radar-compare-table">
              <thead>
                <tr>
                  <th>Dia</th>
                  <th>Loja</th>
                  <th>Último preço</th>
                  <th>Mínimo / máximo</th>
                  <th>Disponibilidade</th>
                  <th>Verificações</th>
                </tr>
              </thead>
              <tbody>
                {[...series].reverse().map((point: any) => (
                  <tr key={point.discovered_offer_id + point.day}>
                    <td>{shortDay(point.day)}</td>
                    <td>{stores[point.store_slug]}</td>
                    <td>{money(point.last_price)}</td>
                    <td>
                      {money(point.min_price)} / {money(point.max_price)}
                    </td>
                    <td>
                      {point.available === true
                        ? 'Disponível'
                        : point.available === false
                          ? 'Indisponível'
                          : 'Não informado'}
                    </td>
                    <td>{point.sample_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      ) : (
        <section className="panel">
          <Empty
            title="O histórico começa com uma verificação real"
            description="Selecione um produto encontrado pelo Radar. O gráfico aparece quando há preços coletados no período e modalidade escolhidos."
          />
        </section>
      )}
      <p className="radar-table-note">
        O preço riscado da loja não preenche o histórico. Versões antigas de um anúncio são mantidas
        separadas; nesse caso, a comparação com outras lojas fica desativada.
      </p>
    </>
  );
}
