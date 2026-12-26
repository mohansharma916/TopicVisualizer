import type { Block, Scene } from "@/lib/scene";
import styles from "./parts.module.css";

export type Piece = NonNullable<Block["piece"]> | "traffic" | "current";

const about: Record<Piece, [name: string, text: string]> = {
  phone: ["Device", "Somebody's phone or computer. It asks for things and shows the answers."],
  server: ["Server", "A computer that waits for requests and answers them."],
  balancer: ["Load balancer", "Gives each request to one of the servers behind it."],
  cache: ["Cache", "Small and fast. It keeps copies of recent answers in memory."],
  database: ["Database", "Keeps the data safe on disk, also when the power goes off."],
  router: ["Router", "Passes packets on towards the network they are meant for."],
  gate: ["Gate", "Looks at everything that arrives, and lets it pass or keeps it out."],
  battery: ["Battery", "Pushes the current around the circuit, out of its plus side."],
  switch: ["Switch", "Closes the circuit to let current through, and opens it to stop the current."],
  resistor: ["Resistor", "Holds the current back. The coloured rings are a code for its ohms."],
  lamp: ["Lamp", "Has a thin wire inside that glows when current heats it."],
  led: ["LED", "Gives light when current goes through it in the right direction."],
  capacitor: ["Capacitor", "Stores some charge, and gives it back when the voltage around it falls."],
  traffic: ["Traffic", "Each dot stands for many requests on their way. They stand still while you read this."],
  current: ["Current", "The dots are the current. More current, faster dots. They stand still while you read this."],
  chip: ["Chip", "A small computer. A program switches its pin on and off, but the pin can give only a little current."],
  transistor: ["Transistor", "A switch without moving parts. A small current at its base lets a larger one through."],
};

type SwitchesProps = { machines: { id: string; name: string }[]; up: boolean[]; onSwitch: (which: number) => void };

/** Stops and starts the machines of a system that is running. */
export function Switches({ machines, up, onSwitch }: SwitchesProps) {
  return (
    <div className={styles.parts}>
      <div role="group" aria-label="Stop and start">
        {machines.map(({ id, name }, i) => (
          <button key={id} type="button" data-stopped={!up[i] || undefined} onClick={() => onSwitch(i)}>
            {up[i] ? "Stop" : "Start"} {name}
          </button>
        ))}
      </div>
    </div>
  );
}

type Props = { scene: Scene; picked: Piece | null; onPick: (piece: Piece) => void };

/** What the picture shows, by name. Choosing one marks it in the picture and says what it does. */
export function Parts({ scene, picked, onPick }: Props) {
  const shown = new Set(
    scene.entities.flatMap((e): Piece[] => {
      if (e.kind === "block") return e.piece ? [e.piece] : [];
      if (e.kind === "arrow") return e.flow ? ["traffic"] : [];
      return e.kind === "wire" && e.flow ? ["current"] : [];
    }),
  );
  const pieces = (Object.keys(about) as Piece[]).filter((piece) => shown.has(piece));
  return (
    <div className={styles.parts}>
      <p role="status">
        {picked && shown.has(picked) && (
          <span>
            <strong>{about[picked][0]}.</strong> {about[picked][1]}
          </span>
        )}
      </p>
      {pieces.length > 0 && (
        <div role="group" aria-label="In this picture">
          {pieces.map((piece) => (
            <button key={piece} type="button" aria-pressed={piece === picked} onClick={() => onPick(piece)}>
              {about[piece][0]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
