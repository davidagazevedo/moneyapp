import { useSession } from "@/auth";
import { Card, Muted, Screen, Title } from "@/components/ui";

export default function Perfil() {
  const { session } = useSession();
  return (
    <Screen>
      <Card>
        <Title>Meu perfil</Title>
        <Muted>E-mail</Muted>
        <Title>{session?.user.email ?? ""}</Title>
      </Card>
    </Screen>
  );
}
