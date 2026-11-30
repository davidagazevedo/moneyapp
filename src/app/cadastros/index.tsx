import { Btn, Card, Muted, Screen, Title } from "@/components/ui";
import { useRouter } from "expo-router";

export default function Cadastros() {
  const router = useRouter();
  return (
    <Screen>
      <Card>
        <Title>Contas</Title>
        <Muted>Carteira, conta corrente, poupança, investimentos.</Muted>
        <Btn
          label="Abrir contas"
          onPress={() => router.push("/cadastros/contas")}
        />
      </Card>
      <Card>
        <Title>Tipos de lançamento</Title>
        <Muted>Defina se cada tipo soma ou subtrai do saldo.</Muted>
        <Btn
          label="Abrir tipos"
          onPress={() => router.push("/cadastros/tipos")}
        />
      </Card>
      <Card>
        <Title>Categorias</Title>
        <Muted>Cada categoria pertence a um tipo.</Muted>
        <Btn
          label="Abrir categorias"
          onPress={() => router.push("/cadastros/categorias")}
        />
      </Card>
      <Btn
        label="Voltar ao início"
        variant="outline"
        onPress={() => router.replace("/")}
      />
    </Screen>
  );
}
