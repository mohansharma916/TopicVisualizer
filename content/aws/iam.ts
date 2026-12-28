import type { BuildSteps, Lesson, Step } from "@/lib/lesson";
import type { Tone } from "@/lib/scene";
import { bucket } from "../aws";
import { counters, line, spot } from "../kit";
import { note, table, theatre } from "../security";

export type Statement = { effect: "Allow" | "Deny"; action: string; resource: string };
export const policy: Statement[] = [
  { effect: "Allow", action: "s3:GetObject", resource: "*" },
  { effect: "Allow", action: "s3:*", resource: "photos/*" },
  { effect: "Deny", action: "s3:DeleteObject", resource: "*" },
];

/** Whether a pattern of a policy fits. A star stands for any text. */
export const fits = (pattern: string, text: string) => new RegExp(`^${pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`).test(text);

/** Decides as IAM does within one account: a Deny that fits always wins, then an Allow, and otherwise the answer is no. */
export function decide(action: string, resource: string, statements = policy) {
  const find = (effect: Statement["effect"]) => statements.findIndex((s) => s.effect === effect && fits(s.action, action) && fits(s.resource, resource));
  const [deny, allow] = [find("Deny"), find("Allow")];
  return { deny, allow, isAllowed: deny < 0 && allow >= 0 };
}

const people = theatre(
  {
    who: { piece: "phone", place: [-10, 5], name: "Ann" },
    iam: { piece: "gate", place: [-1, 5], name: "IAM" },
  },
  [["who", "iam"]],
);
type Picture = NonNullable<Parameters<typeof people>[0]> & { /** Anybody can do anything with the files. */ open?: boolean };

/** Whoever asks, IAM, and the files behind it. */
const draw = ({ open, props = [], without = [], ...rest }: Picture) =>
  people({ ...rest, without, props: [...bucket("bucket", [8, 5], "files", open ? "active" : undefined), ...(without.includes("iam") ? [line("who", "bucket")] : [line("iam", "bucket")]), ...props] });

/** The policy, with the lines that fit marked. */
const list = (tones: (Tone | undefined)[] = [], statements = policy) =>
  table("statement", spot(-3, -9.5), statements.map(({ effect, action, resource }, i) => ({ id: String(i), cells: [effect, action, resource], tone: tones[i] })));
const asks = (text: string, tone?: Tone, hasPassed = false) => note(`ask-${text}`, hasPassed ? [3.4, 7.4] : [-5.4, 7.4], text, { host: hasPassed ? "bucket" : "iam", from: "who", tone });

const [cat, bill] = ["photos/cat.jpg", "bills/7.pdf"];
const actions = { read: "s3:GetObject", write: "s3:PutObject", delete: "s3:DeleteObject" };

const steps: Step[] = [
  {
    title: "One key that opens everything",
    text: "A new AWS account has one login: the root user. It may do anything, from reading a file to deleting the whole company. You give it to Ann, to a colleague and to a program. One of them loses it.",
    callout: { kind: "watch-out", text: "Protect the root user with a second factor, and then do not use it for daily work." },
    scene: draw({ names: { who: "everybody" }, red: ["who"], without: ["iam"], open: true }),
  },
  {
    title: "Everybody gets their own login",
    text: "IAM is the part of AWS that asks two things about every request: who are you, and may you do this? Ann gets an identity of her own. At first, it may do nothing at all. The normal answer of IAM is no.",
    callout: { kind: "idea", text: "What nobody has allowed is forbidden." },
    scene: draw({ props: [asks("read cat.jpg", "active")] }),
    counters: counters({ "Rules for Ann": 0, Answer: "no" }),
    lines: [0, 5],
  },
  {
    title: "A policy says what is allowed",
    text: "A policy is a list of statements. Each has three parts: Allow or Deny, the action, and the thing it is about. This one says: you may read objects in S3, and the star means every one of them.",
    scene: draw({ props: list(["done"], policy.slice(0, 1)) }),
    counters: counters({ "Rules for Ann": 1 }),
    lines: [3],
  },
  {
    title: "Ann reads a bill",
    text: "She asks for bills/7.pdf. The action is s3:GetObject. IAM goes through the statements, finds one that fits, and lets the request pass. This happens for every single request, not only at the login.",
    scene: draw({ green: ["iam"], props: [...list(["done"], policy.slice(0, 1)), asks("read 7.pdf", "done", true)] }),
    counters: counters({ Action: actions.read, Answer: "yes" }),
    lines: [0, 3, 4],
  },
  {
    title: "She may not change it",
    text: "Now she tries to save a new bills/7.pdf. That is a different action, s3:PutObject. The first line is only about reading, the second only about photos. Nothing fits, so the answer is no.",
    scene: draw({ red: ["iam"], props: [...list([], policy.slice(0, 2)), asks("write 7.pdf", "active")] }),
    counters: counters({ Action: actions.write, Answer: "no" }),
    lines: [3, 5],
  },
  {
    title: "A Deny always wins",
    text: "The second line allows everything with photos, also deleting. The third forbids deleting anywhere. Both fit when Ann deletes cat.jpg. IAM looks for a Deny first, so the answer is no. The order of the lines does not matter.",
    callout: { kind: "idea", text: "Use Deny for what must never happen, whatever else somebody allows later." },
    scene: draw({ red: ["iam"], props: [...list([undefined, "done", "active"]), asks("delete cat.jpg", "active")] }),
    counters: counters({ Action: actions.delete, "Allow fits": "yes", "Deny fits": "yes", Answer: "no" }),
    lines: [1, 2],
  },
  {
    title: "Programs need rights as well",
    text: "Your shop's server reads the photos too. Do not write Ann's key into the program: it would end up in the code, and one day on the internet. Give the server a role. AWS then hands it keys that stop working after a few hours.",
    callout: { kind: "watch-out", text: "Keys in public code are found by programs within minutes." },
    scene: draw({ names: { who: "shop, with a role" }, green: ["who", "iam"], props: [...list(["done"], policy.slice(0, 1)), asks("read cat.jpg", "done", true)] }),
    lines: [0, 3, 4],
  },
  {
    title: "The star is quick, and dangerous",
    text: "Something does not work, so somebody writes: allow every action on everything. Now it works. It also works for whoever steals this login. Allow what the work needs, look at what is really used, and take away the rest.",
    callout: { kind: "watch-out", text: "Action * on resource * makes a small mistake into the end of the company." },
    scene: draw({ open: true, red: ["who", "iam"], props: list(["active"], [{ effect: "Allow", action: "*", resource: "*" }]) }),
  },
  {
    title: "The whole idea",
    text: "Every request to AWS passes IAM. It looks for a Deny that fits, then for an Allow, and says no if there is neither. Give people their own identity, give programs roles, and allow only what the work needs.",
    scene: draw({ green: ["who", "iam"], props: [...list(["done"]), asks("read cat.jpg", "done", true)] }),
  },
];

/** The learner asks for something, and sees which lines of the policy decide. */
export const build: BuildSteps = (values) => {
  const what = values.action.trim().toLowerCase();
  if (!(what in actions)) return { error: "Choose what to do: read, write or delete." };
  const object = values.object.trim();
  if (!/^[a-z]{1,8}\/[a-z0-9.-]{1,12}$/.test(object)) return { error: "Write the object as folder/name, in small letters, such as photos/cat.jpg." };
  const action = actions[what as keyof typeof actions];
  const { deny, allow, isAllowed } = decide(action, object);
  const name = object.split("/")[1];
  const tones = policy.map((_, i): Tone | undefined => (i === deny ? "active" : i === allow ? "done" : undefined));
  return {
    steps: [
      {
        title: "The request",
        text: `Ann wants to ${what} ${object}. For IAM, that is the action ${action} on the resource ${object}.`,
        scene: draw({ props: [...list(), asks(`${what} ${name}`)] }),
        counters: counters({ Action: action }),
        lines: [0],
      },
      {
        title: "Is there a Deny that fits?",
        text: deny < 0 ? "The only Deny is about deleting, and this is something else. So nothing forbids it. That alone is not a yes." : "Yes. The third line forbids deleting, whatever the object is. IAM can stop here: the answer is no.",
        scene: draw({ red: deny < 0 ? [] : ["iam"], props: [...list(deny < 0 ? [] : [undefined, undefined, "active"]), asks(`${what} ${name}`, deny < 0 ? undefined : "active")] }),
        lines: deny < 0 ? [1] : [1, 2],
      },
      {
        title: isAllowed ? "An Allow fits: yes" : deny < 0 ? "Nothing fits: no" : "An Allow cannot help",
        text: isAllowed
          ? `Line ${allow + 1} allows ${policy[allow].action} on ${policy[allow].resource}. The request may pass.`
          : deny < 0
            ? "No line allows this action on this object. Nobody has forbidden it, but nobody has allowed it either."
            : allow < 0
              ? "No line allows it either. But even if one did, the Deny would win."
              : `Line ${allow + 1} would allow it. The Deny wins all the same.`,
        scene: draw({ green: isAllowed ? ["iam"] : [], red: isAllowed ? [] : ["iam"], props: [...list(tones), asks(`${what} ${name}`, isAllowed ? "done" : "active", isAllowed)] }),
        counters: counters({ "Allow fits": allow < 0 ? "no" : "yes", "Deny fits": deny < 0 ? "no" : "yes", Answer: isAllowed ? "yes" : "no" }),
        lines: isAllowed ? [3, 4] : deny < 0 ? [5] : [2],
      },
    ],
  };
};

export const lesson: Lesson = {
  subject: "aws",
  slug: "iam",
  title: "IAM: Who May Do What",
  seoTitle: "AWS IAM Policies Explained Visually, Step by Step",
  description: "See how AWS IAM decides every request: why the normal answer is no, why a Deny always wins, and why programs get roles instead of keys. Try your own.",
  intro:
    "IAM stands for Identity and Access Management. It checks every request to AWS: who is asking, and does a policy allow this action on this thing? If a statement denies it, the answer is no. If one allows it, the answer is yes. If nothing fits, the answer is no as well.",
  code: [
    "for every request: who, action, resource",
    "  a Deny fits?",
    "    answer no",
    "  an Allow fits?",
    "    answer yes",
    "  otherwise: answer no",
  ],
  steps,
  input: [
    { name: "action", label: "read, write or delete", value: "delete" },
    { name: "object", label: "Object", value: cat },
  ],
  questions: [
    {
      after: "Ann reads a bill",
      ask: "Ann's policy allows reading everything, and every action on photos. May she overwrite a bill?",
      options: ["Yes, she can already read it", "No, nothing allows it", "Only if she asks twice"],
      answer: 1,
      why: `Writing is another action than reading, and ${bill} is not a photo. What no line allows is forbidden.`,
    },
    {
      after: "She may not change it",
      ask: "One line allows deleting photos, another forbids deleting anything. What wins?",
      options: ["The Allow, it is more exact", "The line that comes last", "The Deny"],
      answer: 2,
      why: "A Deny that fits always wins. Neither the order nor how exact a line is makes a difference.",
    },
  ],
  notes: [
    {
      title: "The policy as AWS stores it",
      paragraphs: ["Policies are written in JSON. A bucket and its objects have long names, called ARNs. This is Ann's list from the lesson, for a bucket called shop-files."],
      code: [
        {
          language: "JSON",
          source: `{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::shop-files/*"
    },
    {
      "Effect": "Allow",
      "Action": "s3:*",
      "Resource": "arn:aws:s3:::shop-files/photos/*"
    },
    {
      "Effect": "Deny",
      "Action": "s3:DeleteObject",
      "Resource": "*"
    }
  ]
}`,
        },
      ],
    },
    {
      title: "Words you will meet",
      list: [
        "Root user: the first login of an account. IAM's policies do not limit it.",
        "User: a login for one person or program, with a password or keys that last until you change them.",
        "Role: rights without a password. Whoever may take on the role gets keys that work for a limited time. AWS recommends roles for programs, and for people too.",
        "Policy: the list of statements. It can belong to a user, a group or a role, or to a thing such as a bucket.",
      ],
    },
    {
      title: "When there are more rules",
      list: [
        "A bucket can have its own policy. Within one account, it is enough if either Ann's policy or the bucket's policy allows the request.",
        "Between two accounts, both sides must allow it.",
        "A company can set limits for whole accounts, called service control policies. They allow nothing by themselves. They only say what can be allowed at most.",
        "In every one of these lists, a Deny that fits wins.",
      ],
    },
    {
      title: "Common mistakes",
      list: [
        "Using the root user every day, or without a second factor.",
        "Keys in the code, in a chat or in a picture of the screen.",
        "Allowing everything “for now”.",
        "Mixing up the bucket and its objects: listing a bucket and reading what is in it are two actions on two different names.",
      ],
    },
  ],
  keywords: ["identity and access management", "policy", "role", "allow", "deny", "least privilege", "permissions", "access denied", "root user", "arn", "access key"],
  related: [
    { path: "/security/access-control", why: "The same question on your own website: are you allowed to see this?" },
    { path: "/aws/s3", why: "The files that these rules protect." },
  ],
};
