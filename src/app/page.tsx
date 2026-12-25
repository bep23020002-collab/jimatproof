import Look from "@/components/Look";
import Home from "@/components/Home";
import game from "../../data/seller-game.json";
import "./home.css";

export default function Page() {
  return (
    <Look>
      <Home game={game} />
    </Look>
  );
}
