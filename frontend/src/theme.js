import { CircleDot, Goal, Swords } from "lucide-react";

export const SPORTS = {
  cricket: {
    name: "Cricket", icon: CircleDot,
    grad: "from-rose-800 via-red-700 to-rose-500", soft: "bg-rose-50 text-rose-800 ring-rose-200",
    solid: "bg-rose-700", text: "text-rose-700",
    asks: ["What is LBW and when is a batter out?", "How does an over work?", "What is a no-ball?", "What does a wicket-keeper do?"],
  },
  football: {
    name: "Football", icon: Goal,
    grad: "from-rose-800 via-red-700 to-rose-500", soft: "bg-rose-50 text-rose-800 ring-rose-200",
    solid: "bg-rose-700", text: "text-rose-700",
    asks: ["Explain offside like I'm new", "When is a penalty given?", "What does a striker do?", "Yellow card vs red card?"],
  },
  kabaddi: {
    name: "Kabaddi", icon: Swords,
    grad: "from-rose-800 via-red-700 to-rose-500", soft: "bg-rose-50 text-rose-800 ring-rose-200",
    solid: "bg-rose-700", text: "text-rose-700",
    asks: ["What is a do-or-die raid?", "How is a bonus point scored?", "What is a super tackle?", "What happens in an all-out?"],
  },
};
export const SPORT_LIST = Object.keys(SPORTS);
export const GENERIC_ASKS = ["How does cricket scoring work?", "Explain offside in football", "What is a raid in kabaddi?", "Which sport is easiest to learn first?"];
