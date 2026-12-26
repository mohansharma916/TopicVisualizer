"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import type { Exchange, Field, Packet } from "@/lib/lesson";
import styles from "./packets.module.css";

const sizeOf = (fields: Field[]) => fields.reduce((sum, { hex }) => sum + hex.length / 2, 0);
const nameIn = (exchange: Exchange) => (id: string) => exchange.hosts.find((host) => host.id === id)!.name;
const receivers = ({ to, also = [] }: Packet) => (also.length > 0 ? ["everyone"] : [to]);

/** Most packets are milliseconds apart, but some are sent hours later. */
const clock = (ms: number) => (ms < 10_000 ? `${ms} ms` : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${ms / 3_600_000 < 10 ? Math.round(ms / 360_000) / 10 : Math.round(ms / 3_600_000)} h`);

const MANY = 48;
/** The bytes with spaces between them. Long runs, such as encrypted data, are cut short. */
function spaced(hex: string) {
  const all = hex.match(/../g)!;
  return all.length > MANY ? `${all.slice(0, 16).join(" ")} … and ${all.length - 16} more` : all.join(" ");
}

type Props = { exchange: Exchange; /** How many packets have been sent so far. */ sent: number; /** The field the step is about. */ field?: string };
type Choice = { sent: number; asked?: string; packet: number; layer: number; field: number | null };

/** The packets sent so far, and the bytes of one of them. Every step opens its newest packet. */
export function PacketPanel({ exchange, sent, field }: Props) {
  const [chosen, setChosen] = useState<Choice | null>(null);
  const packets = exchange.packets.slice(0, sent);

  function open(packet: number): Choice {
    const { layers } = packets[packet];
    const layer = layers.findIndex(({ fields }) => fields.some(({ name }) => name === field));
    const isAsked = packet === sent - 1 && layer >= 0;
    return isAsked
      ? { sent, asked: field, packet, layer, field: layers[layer].fields.findIndex(({ name }) => name === field) }
      : { sent, asked: field, packet, layer: layers.length - 1, field: null };
  }

  if (sent === 0) {
    return (
      <section className={styles.panel} aria-labelledby="packets">
        <h2 id="packets">Packets</h2>
        <p>Nothing has been sent yet.</p>
      </section>
    );
  }

  const now = chosen?.sent === sent && chosen.asked === field ? chosen : open(sent - 1);
  const packet = packets[now.packet];
  const layer = packet.layers[now.layer];
  const picked = now.field === null ? null : layer.fields[now.field];
  const name = nameIn(exchange);

  return (
    <section className={styles.panel} aria-labelledby="packets">
      <h2 id="packets">Packets</h2>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">Time</th>
            <th scope="col">From</th>
            <th scope="col">To</th>
            <th scope="col">Protocol</th>
            <th scope="col">What it says</th>
          </tr>
        </thead>
        <tbody>
          {packets.map((p, i) => (
            <tr key={i} onClick={() => setChosen(open(i))} data-chosen={i === now.packet || undefined}>
              <td>{clock(p.at)}</td>
              <td>{name(p.from)}</td>
              <td>{receivers(p).map((id) => (id === "everyone" ? id : name(id)))}</td>
              <td>{p.layers.at(-1)!.name === "Data" ? p.layers.at(-2)!.name : p.layers.at(-1)!.name}</td>
              <td>
                <button type="button" aria-pressed={i === now.packet}>
                  {p.info}
                  {p.lost && <strong> Lost</strong>}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className={styles.inspector}>
        <h3>
          Inside packet {now.packet + 1}: {sizeOf(packet.layers.flatMap(({ fields }) => fields))} bytes
        </h3>
        <div className={styles.layers} role="group" aria-label="Parts of the packet">
          {packet.layers.map((part, i) => (
            <button key={i} type="button" aria-pressed={i === now.layer} onClick={() => setChosen({ ...now, layer: i, field: null })}>
              {part.name} <span>{sizeOf(part.fields)} bytes</span>
            </button>
          ))}
        </div>
        <ul className={styles.fields} aria-label={`Fields of ${layer.name}`}>
          {layer.fields.map((f, i) => (
            <li key={i}>
              <button type="button" aria-pressed={i === now.field} onClick={() => setChosen({ ...now, field: i })}>
                <span>{f.name}</span> <span>{f.value}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className={styles.side}>
          {/* The same choice as the list of fields, for the mouse. The chosen bytes are also read out below. */}
          <p className={styles.bytes} aria-hidden="true">
            {packet.layers.map((part, l) =>
              part.fields.map((f, i) => (
                <Fragment key={`${l}-${i}`}>
                  <span
                    data-layer={l === now.layer || undefined}
                    data-chosen={(l === now.layer && i === now.field) || undefined}
                    onClick={() => setChosen({ ...now, layer: l, field: i })}
                  >
                    {spaced(f.hex)}
                  </span>{" "}
                </Fragment>
              )),
            )}
          </p>
          <p className={styles.meaning} aria-live="polite">
            {picked ? (
              <>
                <strong>{picked.name}</strong> <code>{spaced(picked.hex)}</code> {picked.value}
                {picked.note && <span>{picked.note}</span>}
              </>
            ) : (
              "Choose a field to see its bytes and what they mean. Each pair of characters is one byte."
            )}
          </p>
        </div>
      </div>
    </section>
  );
}

/** The same packets as arrows between the machines, from top to bottom in time. */
export function SequenceView({ exchange, sent }: Omit<Props, "field">) {
  const { hosts } = exchange;
  const box = useRef<HTMLDivElement>(null);
  const name = nameIn(exchange);
  const middle = (id: string) => (hosts.findIndex((host) => host.id === id) + 0.5) / hosts.length;

  useEffect(() => {
    box.current!.scrollTop = box.current!.scrollHeight;
  }, [sent]);

  return (
    <div ref={box} className={styles.sequence} tabIndex={0} role="region" aria-label="Sequence of packets">
      <div className={styles.hosts} style={{ gridTemplateColumns: `repeat(${hosts.length}, 1fr)` }} aria-hidden="true">
        {hosts.map(({ id, name }) => (
          <span key={id}>{name}</span>
        ))}
      </div>
      <ol>
        {hosts.map(({ id }) => (
          <li key={id} aria-hidden="true" className={styles.life} style={{ left: `${middle(id) * 100}%` }} />
        ))}
        {exchange.packets.slice(0, sent).map((packet, i) => {
          const from = middle(packet.from);
          const farthest = [packet.to, ...(packet.also ?? [])].map(middle);
          const left = Math.min(from, ...farthest);
          const width = Math.max(from, ...farthest) - left;
          return (
            <li key={i} className={styles.sent} data-new={i === sent - 1 || undefined}>
              <span className={styles.hidden}>
                {name(packet.from)} to {receivers(packet).map((id) => (id === "everyone" ? id : name(id)))}:{" "}
              </span>
              <span className={styles.says} style={{ left: `${(left + width / 2) * 100}%` }}>
                {packet.info}
                {packet.lost && <strong> Lost</strong>}
              </span>
              {farthest.map((to, n) => (
                <span
                  key={n}
                  className={styles.wire}
                  data-back={to < from || undefined}
                  data-lost={packet.lost}
                  style={{ left: `${Math.min(from, to) * 100}%`, width: `${Math.abs(to - from) * 100}%` }}
                />
              ))}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
