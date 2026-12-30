// Las cartas. b: bando de partida. El dibujo de cada una está en grabados.js.
// cards: cuántas cartas entran juntas. Todos los textos se editan aquí.

export const GRUPOS = [
  { id: "lobos", n: "Lobos" },
  { id: "aldea", n: "Aldea" },
  { id: "ambiguo", n: "Ambiguos" },
  { id: "solo", n: "Solitarios" },
];

const GANA = {
  lobos: "Ganas si los lobos eliminan a todos los demás.",
  aldea: "Ganas si la aldea elimina a todos los lobos.",
};

const R = (id, n, b, corto, hace, cuando, extra = {}) => ({ id, n, b, corto, hace, cuando, gana: GANA[b], cards: 1, ...extra });

export const ROLES = [
  R("lobo", "Hombre Lobo", "lobos", "Devora a alguien cada noche",
    "Cada noche despiertas con los demás lobos y eligen juntos a una víctima. De día finges ser parte de la aldea.", "Todas las noches", { max: 8 }),
  R("feroz", "Lobo Feroz", "lobos", "Devora a una segunda víctima",
    "Cazas con la manada y después despiertas solo para devorar a alguien más. Pierdes esa segunda víctima cuando muere cualquier lobo, el Niño Salvaje o el Perro Lobo.", "Todas las noches, dos veces"),
  R("infecto", "Infecto Padre de los Lobos", "lobos", "Convierte a una víctima en lobo",
    "Cazas con la manada. Una sola vez en la partida puedes infectar a la víctima: en lugar de morir, se convierte en lobo en secreto.", "Todas las noches"),
  R("albino", "Hombre Lobo Albino", "lobos", "Traiciona a la manada",
    "Cazas con los lobos, pero juegas solo para ti. Noche por medio despiertas otra vez y puedes eliminar a otro lobo.", "Todas las noches, y noche por medio a solas",
    { gana: "Ganas solo si eres el último con vida." }),

  R("aldeano", "Aldeano", "aldea", "Completa las cartas que faltan",
    "No tienes poder. Tus armas son observar, sospechar y convencer.", "Nunca despiertas de noche", { auto: true }),
  R("vidente", "Vidente", "aldea", "Ve la carta de alguien",
    "Cada noche apuntas a una persona y descubres su carta. Ayuda a la aldea sin que los lobos noten quién eres.", "Todas las noches"),
  R("bruja", "Bruja", "aldea", "Una poción salva y otra mata",
    "Tienes dos pociones, cada una de un solo uso: una salva a la víctima de los lobos y la otra elimina a quien quieras. Puedes salvarte a ti.", "Todas las noches, después de los lobos"),
  R("cazador", "Cazador", "aldea", "Si muere, se lleva a alguien",
    "Cuando te eliminan, disparas por última vez y te llevas a la persona que elijas.", "No despiertas; actúas al morir"),
  R("cupido", "Cupido", "aldea", "Enamora a dos personas",
    "La primera noche eliges a dos personas que se enamoran, y puedes ser una de ellas. Si una muere, la otra muere de pena. Si son de bandos distintos, ganan solo si quedan ellas dos.", "La primera noche"),
  R("nina", "Niña Pequeña", "aldea", "Puede espiar a los lobos",
    "Mientras los lobos están despiertos puedes entreabrir los ojos y espiar. Si te descubren, lo más probable es que seas la próxima víctima.", "Espías durante el turno de los lobos"),
  R("protector", "Protector", "aldea", "Protege a alguien de los lobos",
    "Cada noche proteges a una persona del ataque de los lobos. Puedes elegirte a ti, pero no a la misma persona dos noches seguidas.", "Todas las noches, antes de los lobos"),
  R("anciano", "Anciano", "aldea", "Resiste el primer ataque",
    "Sobrevives al primer ataque de los lobos. Pero si te eliminan el voto, la Bruja o el Cazador, la aldea pierde todos sus poderes.", "No despiertas"),
  R("turco", "Cabeza de Turco", "aldea", "Paga los empates",
    "Si la votación termina en empate, te eliminan a ti. A cambio, decides quiénes podrán votar al día siguiente.", "No despiertas"),
  R("tonto", "Tonto del Pueblo", "aldea", "Lo perdonan si lo votan",
    "Si la aldea te condena, muestras tu carta y te perdonan. Sigues jugando, pero ya no puedes votar.", "No despiertas"),
  R("hermanas", "Dos Hermanas", "aldea", "Se conocen y confían",
    "La primera noche abres los ojos y reconoces a tu hermana. Sabes que puedes confiar en ella.", "La primera noche", { cards: 2 }),
  R("hermanos", "Tres Hermanos", "aldea", "Se conocen y confían",
    "La primera noche abres los ojos y reconoces a tus dos hermanos. Sabes que puedes confiar en ellos.", "La primera noche", { cards: 3 }),
  R("zorro", "Zorro", "aldea", "Olfatea a tres vecinos",
    "Cada noche puedes apuntar a tres personas sentadas juntas. Te dirán si hay algún lobo entre ellas. Si no hay ninguno, pierdes el olfato para siempre.", "Todas las noches"),
  R("domador", "Domador de Osos", "aldea", "El oso gruñe si hay un lobo al lado",
    "Cada mañana, si una de las dos personas vivas sentadas a tu lado es lobo, tu oso gruñe y todos lo escuchan.", "No despiertas; el oso actúa en la mañana"),
  R("juez", "Juez Tartamudo", "aldea", "Provoca una segunda votación",
    "La primera noche acuerdas una seña secreta con quien narra. Una vez en la partida, haz la seña durante la votación y habrá otra de inmediato, sin debate.", "La primera noche"),
  R("caballero", "Caballero de la Espada Oxidada", "aldea", "Contagia al lobo que lo devora",
    "Si los lobos te devoran, el primer lobo sentado a tu izquierda se contagia con tu espada y muere a la noche siguiente.", "No despiertas"),
  R("cuervo", "Cuervo", "aldea", "Suma dos votos contra alguien",
    "Cada noche puedes acusar a una persona. En la votación siguiente parte con dos votos en contra.", "Todas las noches"),
  R("confianza", "Aldeano-Aldeano", "aldea", "Todos saben que es inocente",
    "Tu carta es de aldeano por los dos lados, así que todos saben que eres inocente. No tienes poder, pero sí credibilidad.", "Nunca despiertas de noche"),

  R("ladron", "Ladrón", "ambiguo", "Puede cambiar su carta",
    "La primera noche ves las dos cartas que sobraron y puedes cambiar la tuya por una. Si las dos son lobos, tienes que tomar una.", "La primera noche",
    { gana: "Ganas con el bando de la carta que te quedes." }),
  R("sirvienta", "Abnegada Sirvienta", "ambiguo", "Toma la carta de un condenado",
    "Cuando la aldea condena a alguien, puedes intervenir antes de que muestre su carta y quedarte con ella. No puedes si estás enamorada.", "No despiertas; actúas tras la votación",
    { gana: "Ganas con la aldea, o con el bando de la carta que tomes." }),
  R("comediante", "Comediante", "ambiguo", "Usa tres poderes prestados",
    "Hay tres cartas apartadas. Cada noche puedes usar el poder de una de ellas, y esa carta ya no vuelve.", "Todas las noches",
    { gana: GANA.aldea }),
  R("nino", "Niño Salvaje", "ambiguo", "Se vuelve lobo si muere su modelo",
    "La primera noche eliges a una persona como modelo. Mientras viva, eres de la aldea. Si muere, te conviertes en lobo y cazas con la manada.", "La primera noche",
    { gana: "Ganas con la aldea o, si te transformas, con los lobos." }),
  R("perro", "Perro Lobo", "ambiguo", "Elige si es aldeano o lobo",
    "La primera noche decides si serás aldeano o lobo durante toda la partida. Nadie más lo sabrá.", "La primera noche",
    { gana: "Ganas con el bando que elijas." }),

  R("flautista", "Flautista", "solo", "Hechiza a toda la aldea",
    "Cada noche hechizas a dos personas. Ellas se enteran, pero siguen jugando normal.", "Todas las noches, al final",
    { gana: "Ganas solo si hechizas a todas las personas vivas." }),
  R("angel", "Ángel", "solo", "Quiere morir al principio",
    "Tienes que lograr que te eliminen la primera noche o en la primera votación. Si no resulta, sigues como aldeano.", "No despiertas",
    { gana: "Ganas solo si te eliminan al comienzo. Después de eso, ganas con la aldea." }),
];

export const ROLE = Object.fromEntries(ROLES.map((r) => [r.id, r]));
export const LOBUNOS = ["lobo", "feroz", "infecto", "albino"];
export const bandoDe = (r) => GRUPOS.find((g) => g.id === r.b).n;
