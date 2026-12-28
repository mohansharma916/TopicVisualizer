import type { Subject } from "./lesson";

type SubjectPage = { seoTitle: string; description: string; intro: string };

/** Text for each subject's own page. A subject needs this before its first lesson is published. */
export const subjectPages: Partial<Record<Subject, SubjectPage>> = {
  algorithms: {
    seoTitle: "Learn Algorithms Visually, Step by Step",
    description:
      "Free animated lessons on searching, sorting, linked lists, trees and graphs. Move one step at a time, try your own numbers and read the code.",
    intro:
      "An algorithm is a recipe for solving a problem. These lessons run the real thing and show every move it makes, so you can see why it works before you read the code. New to this? Take them in order.",
  },
  "system-design": {
    seoTitle: "Learn System Design Visually, Step by Step",
    description:
      "Free animated lessons on how large sites work: requests, load balancing, caching, replication, sharding and queues. Break things and see what happens.",
    intro:
      "System design is about making many machines work as one. In these lessons you follow messages between phones, servers and databases, and see what happens when there are too many of them or when a machine stops. New to this? Take them in order.",
  },
  protocols: {
    seoTitle: "Learn Network Protocols Visually, Packet by Packet",
    description:
      "Free animated lessons on DNS, TCP, UDP, HTTP, TLS and DHCP. Watch packets travel, open them, and see what every single byte means.",
    intro:
      "A protocol is an agreement on who says what, and when. In these lessons you follow real packets between a phone, a router and servers, as a map, as a list or as a sequence. Open any packet to see its bytes and what they mean.",
  },
  electronics: {
    seoTitle: "Learn Electronics Visually, with Live Circuits",
    description:
      "Free animated lessons on circuits, Ohm's law, LEDs, capacitors and transistors. Drag a slider and see the current change in the same moment.",
    intro:
      "Electronics is about guiding tiny charges through a loop. In these lessons you see them move, and every number is calculated for the circuit you are looking at. Drag the sliders and try to break things: here, it costs nothing. New to this? Take them in order.",
  },
  security: {
    seoTitle: "Learn Cybersecurity Visually, Step by Step",
    description:
      "Free animated lessons on passwords, passkeys, encryption, SQL injection, XSS, access control and firewalls. See each attack, then what stops it.",
    intro:
      "Security is about what happens when somebody does not play by the rules. These lessons show an attack from the side of the defender: how it works, why it was possible, and what closes the hole. Whatever belongs to the attacker is red. Try things only on what is yours.",
  },
  ai: {
    seoTitle: "Learn AI and LLMs Visually, Step by Step",
    description:
      "Free animated lessons on tokens, attention, training, prompts, RAG, AI agents, memory, MCP, LangChain and LangGraph. See inside, and try it.",
    intro:
      "An LLM writes texts, answers questions and runs tools, and it is easy to believe that it thinks like us. These lessons open it up: what it reads, how it picks each word, how you give it facts and tools, and how you find out where it goes wrong. New to this? Take them in order.",
  },
  aws: {
    seoTitle: "Learn AWS Visually, Step by Step",
    description:
      "Free animated lessons on AWS basics: Regions and zones, IAM, VPC, S3, EC2 Auto Scaling and Lambda. See each part work, and try your own numbers.",
    intro:
      "Amazon Web Services rents out computers, storage and networks over the internet. Its parts have short names and long manuals. These lessons show what the most used ones do, why they exist, and where they bite. You need no AWS account for them. New to this? Take them in order.",
  },
};
