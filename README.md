# Screw Puzzle

Coleção de jogos de puzzle feita com **Phaser 4** + **TypeScript** + **Vite**, com física
**Matter.js**. A tela inicial é um **menu principal** com o catálogo de jogos; o primeiro jogo
registrado é o **Nail Sort**.

## Nail Sort

Tabuleiro responsivo 720×1280: placas coloridas empilhadas, cada uma com parafusos, **duas
caixas coloridas** (três espaços cada) no topo da tela, alimentadas por uma fila que a fase
declara, e uma **bandeja de seis buracos** na parte inferior.

## Requisitos

- Node.js 20 ou superior
- Para gerar o APK: **JDK 21** e o **Android SDK** com `platforms;android-36` e
  `build-tools;35.0.0` (o Gradle vem no projeto, em `android/gradlew.bat`). Android Studio é
  opcional - só faz falta para depurar com o aparelho na mão.

## Comandos

```bash
npm install     # instala as dependências
npm run dev     # servidor de desenvolvimento (http://localhost:5173)
npm run build   # checagem de tipos + build de produção em dist/
npm run preview # pré-visualiza o build de produção
```

```bash
# Android
npm run android:assets # desenha ícone, ícone adaptativo e splash (só depois de um `cap add`)
npm run android:sync   # build web + sincroniza os arquivos com o projeto Android
npm run android:apk    # build web, sincroniza e compila o APK de debug
npm run android:open   # abre o projeto no Android Studio
```

## Regras

- No topo ficam **duas caixas visíveis**, com **três espaços** cada. A cor de um parafuso decide
  uma única coisa: **em qual caixa ele entra**; caixas de outras cores nunca o recebem.
- A fase declara a **fila de caixas** de que precisa: uma caixa por grupo de três parafusos de
  uma cor. Só duas aparecem por vez, então a caixa concluída deixa o lugar para a próxima da
  fila — o jogador nunca vê uma caixa vazia que a fase não usa nem fica sem lugar para uma cor
  que ela usa.
- Quando os três espaços de uma caixa são preenchidos, ela **é concluída**: os três parafusos
  saem juntos com animação e a posição recebe a próxima caixa da fila. As caixas se revezam.
- Na parte inferior existe uma **bandeja de armazenamento com seis buracos**. Todo parafuso
  removido passa por ela: primeiro ocupa um buraco, depois segue para a caixa visível da sua cor.
  O buraco é reservado no instante do toque, então dois lances nunca disputam a mesma posição, e
  é liberado quando o parafuso é transferido. Enquanto a caixa daquela cor não estiver na tela
  (ainda na fila) ou estiver cheia aguardando a conclusão, o parafuso **espera na bandeja** —
  nada é descartado.
- **Derrota:** tentar remover um parafuso com os **seis buracos da bandeja ocupados**. Nada é
  sobrescrito nem descartado para abrir espaço.
- A **cor da placa é só decoração**: ela nunca é comparada com a cor de um parafuso. O que a
  placa sente é a *quantidade* de parafusos que ainda tem.
- Remover um parafuso balança a placa — ela inclina para o lado oposto aos parafusos que
  sobraram e oscila até parar. Ela **continua suspensa** enquanto tiver pelo menos um
  parafuso, por mais que já tenha perdido vários.
- Só quando o **último** parafuso de uma placa sai é que ela perde a sustentação: vira um corpo
  da física, cai, colide com as outras placas e com o chão e deixa de bloquear o que estava
  atrás dela.
- **Vitória:** tirar todos os parafusos de todas as placas (todas as caixas terminam vazias,
  porque cada cor aparece um múltiplo de 3 vezes). A vitória tem prioridade: se o tabuleiro já
  está limpo, um toque perdido não transforma o resultado em derrota.
- **Acessibilidade:** um parafuso só pode ser removido quando está completamente acessível,
  ou seja, quando **nenhuma placa de camada superior cobre a sua posição** e **nenhum parafuso
  desenhado na frente dele cobre o seu ponto de toque**. O bloqueio não é só visual: enquanto
  está coberto, o parafuso fica apagado *e* tem a área de toque desligada, então o toque passa
  para quem está por cima em vez de remover um parafuso escondido. A acessibilidade é
  recalculada a cada parafuso removido e a cada placa que cai — inclusive no quadro em que um
  parafuso sai e libera o que estava embaixo dele.

## Menu principal e catálogo de jogos

O aplicativo é uma **plataforma**: o Screw Puzzle reúne jogos de puzzle independentes e o Nail
Sort é o primeiro deles. O caminho é sempre o mesmo:

```text
inicialização → menu principal → catálogo ("Jogos") → Nail Sort → gameplay
                       ↑                                   |
                       └────────── botão de voltar ────────┘
```

A navegação inteira acontece **no hash da URL**, sem recarregar a página e sem uma segunda
instância de nada: `#/` é o menu e `#/<id-do-jogo>` (`#/nail-sort`) é o jogo. Isso dá de graça o
botão de voltar do navegador, o gesto de voltar do celular e links compartilháveis; a query
string continua sendo dos jogos (`?stage=`, `?seed=`, `?debug=`).

Cada jogo é um **registro**, não um caso especial do menu:

- `games/types.ts` define o contrato `GameDefinition` — `id` (também a rota), `name`,
  `description`, `status` (`available` | `coming-soon`), `accent`, `preview()` (a arte do card) e
  `launch(host)`, que devolve um `GameHandle` com `isMatchInProgress()` e `destroy()`;
- `games/registry.ts` é a **única lista** de jogos, na ordem em que os cards aparecem. O menu é
  escrito contra o contrato, não contra o Nail Sort: nenhum nome, regra, cor ou cena de jogo
  aparece em `app/menu.ts`;
- `games/nailSort/` é o **adaptador** do jogo atual: sobe o Phaser com a `MainScene` de sempre,
  responde se há partida em andamento e sabe se encerrar. O gameplay não foi reescrito nem
  duplicado — é exatamente o mesmo tabuleiro, as mesmas caixas, a mesma bandeja e a mesma
  progressão;
- `app/shell.ts` é o dono das duas telas: desenha o menu, lê a rota, **abre um jogo por vez**,
  destrói a instância ao sair (cenas, tweens, timers, listeners e canvas) e pergunta antes de
  abandonar uma partida começada;
- `app/phaser.ts` guarda só o boot compartilhado do Phaser (renderer, escala, física); as cenas
  vêm por parâmetro, então cada jogo traz as suas.

O `launch` é assíncrono de propósito: `import('./nailSort')` só baixa o Phaser e a cena quando o
card é aberto. O menu carrega em ~15 kB e o jogo vira um chunk próprio.

### Como registrar um jogo novo

1. Criar a pasta `src/games/<id>/` com as cenas e as regras do jogo (independentes das do Nail
   Sort);
2. Exportar uma função que recebe o elemento host e devolve um `GameHandle` (subindo o Phaser com
   `createGameConfig({ scenes, parent: host })`);
3. Escrever a arte do card (`preview()`), sem depender de nada do catálogo;
4. Adicionar uma entrada em `GAMES` (`src/games/registry.ts`) com `id`, `name`, `description`,
   `status`, `accent`, `preview` e `launch`.

Nada em `app/` precisa mudar: o card, a rota, o botão de voltar e a confirmação de saída passam a
valer para o jogo novo.

### Voltar ao menu

O botão discreto no canto superior esquerdo (e o voltar do navegador) leva ao catálogo sem
recarregar a página. Se a partida já começou, um diálogo simples pergunta antes de sair; a
progressão salva (`game/campaign`, em `localStorage`) não é tocada, então entrar de novo no Nail
Sort retoma a fase em que o jogador estava.

No Android a mesma regra vale para o **botão Voltar do aparelho** (e para o gesto de voltar):
`app/backNavigation.ts` decide a resposta e `app/androidBack.ts` conversa com o Capacitor. Com uma
pergunta na tela, o Voltar responde "não"; dentro de um jogo, ele abre a confirmação e só sai
depois do "sim"; no menu, a pressão é devolvida ao Android, que põe o app em segundo plano - o
jogo nunca é fechado do nada, e o progresso salvo continua intacto.

## Estrutura

```text
index.html              # casca da página: só o host do menu (#app)
vite.config.ts          # build web: caminhos relativos e alvo es2020 (WebView antiga)
capacitor.config.ts     # app Android: id, nome, webDir, cor de fundo e barras do sistema
src/
  main.ts               # sobe o app (menu primeiro) e trata o HMR
  style.css             # menu, cartões, botão de sair, diálogo e host do canvas
  app/                  # plataforma Screw Puzzle (não conhece nenhum jogo)
    shell.ts            # duas telas, rota, abrir/destruir um jogo, confirmação de saída
    router.ts           # rotas do hash (#/ e #/<id>), navegação e assinatura
    menu.ts             # menu principal: marca, seção "Jogos" e cards do registro
    dialog.ts           # diálogo de confirmação "sair da partida?"
    backNavigation.ts   # o que o Voltar do Android faz (puro, testável)
    androidBack.ts      # liga o Voltar do aparelho a essas respostas via Capacitor
    phaser.ts           # GameConfig compartilhado: Phaser.AUTO, Scale.FIT, gravidade Matter
  games/                # catálogo e jogos
    types.ts            # contrato GameDefinition / GameHandle / GameStatus
    registry.ts         # GAMES: a única lista de jogos do catálogo
    nailSort/
      index.ts          # adaptador do Nail Sort (Phaser + MainScene, estado, destroy)
      preview.ts        # arte do card (SVG com a paleta do jogo)
  game/                 # domínio do Nail Sort
    constants.ts        # dados puros compartilhados (resolução, cores, caixas, bandeja, layout)
    types.ts            # tipos do domínio (cores, formatos, specs de nível)
    shapeTemplates.ts   # polígonos unitários e conversões de espaço
    rng.ts              # PRNG determinístico (mesma seed, mesmo tabuleiro)
    difficulty.ts       # curva de dificuldade (cores, placas, camadas, pregos, acessibilidade alvo)
    levelGenerator.ts   # gerador procedural semeado + layout reserva
    campaign.ts         # progressão (fase, seed, save) e opções de URL
  objects/
    boardShape.ts       # placa + parafusos, balanço, queda e limpeza
    screw.ts            # parafuso desenhado com primitivas, toque e animações
    storageBoxes.ts     # as duas caixas visíveis: desenho, conclusão e troca pela fila
    tray.ts             # a bandeja inferior de seis buracos (só o desenho)
  systems/
    accessibility.ts    # quem pode ser removido (placa por camada + prego da frente)
    boardRules.ts       # geometria compartilhada entre cena e validador
    storage.ts          # bandeja + caixas como dados: reserva, transferência e derrota
    levelValidator.ts   # simula a fase inteira (acessibilidade + bandeja + caixas)
    sway.ts             # mola amortecida do balanço da placa (puro, sem Phaser)
  scenes/
    MainScene.ts        # fluxo da fase: tabuleiro, bandeja, caixas, HUD, lances e desfecho
scripts/
  levelReport.spec.ts   # relatório do gerador (npm run report)
  makeAndroidAssets.mjs # ícone, ícone adaptativo e splash do app (npm run android:assets)
android/                # projeto nativo gerado pelo Capacitor (Gradle + Java, sem reescrever o jogo)
```

`constants.ts` só tem um import de tipo (apagado na compilação): as constantes são um módulo
folha, importado pelas cenas e pelo boot do Phaser, o que evita um import circular em tempo de
execução.

## Escala

A resolução de design é fixa (`GAME_WIDTH` × `GAME_HEIGHT` = 720×1280) e todo posicionamento
dentro das cenas usa essas unidades. O Scale Manager (`Phaser.Scale.FIT` +
`Phaser.Scale.CENTER_BOTH`) mede o elemento host do canvas, criado pela shell (`.game-host`), e
encaixa a área 9:16 na tela real, centralizando com letterbox — o mesmo código serve para celular
e desktop. O menu, por ser DOM, usa a largura inteira da janela e passa para uma coluna só em
telas estreitas.

## Física e balanço

As placas nascem como gráficos estáticos, sem corpo: enquanto seguram qualquer parafuso não
podem ser empurradas e a regra de bloqueio continua puramente geométrica.

O balanço é uma **mola angular amortecida** escrita à mão em `systems/sway.ts` (nada de física
descontrolada). Cada remoção aplica um impulso proporcional ao **braço de alavanca** do
parafuso (`offset.x / raio`), então tirar um parafuso da borda direita inclina a placa para a
direita e um parafuso do centro quase não a move. O ângulo de equilíbrio vem da média dos
parafusos que sobraram: a placa **pende para o lado oposto** ao que ainda a segura, e quanto
menos parafusos restam, mais ela se inclina. O ângulo é limitado a `MAX_LEAN` (≈ 7°), para
que uma placa ainda presa nunca pareça prestes a cair. A placa gira em torno do próprio
centro e os parafusos giram junto com ela; a regra de bloqueio continua usando a posição de
repouso de cada parafuso, então alguns graus de balanço nunca mudam o que é alcançável.

A placa só vira corpo Matter (`shape: { type: 'fromVerts', verts: points }`, com **exatamente
os mesmos vértices** do desenho) quando fica sem nenhum parafuso: `drop()` recusa qualquer
placa que ainda tenha parafuso, e a cena só a chama quando a contagem chega a zero. O corpo
nasce já na inclinação do balanço. `Bodies.polygon` não serve aqui porque começa o primeiro
vértice deslocado meio passo (30° em um hexágono), o que giraria o casco de colisão em relação
ao gráfico. Chão e paredes são corpos estáticos criados no primeiro frame, e `restrictMotion()`
limita velocidade e rotação a cada quadro para que as placas tombem em vez de serem lançadas.

## Armazenamento: bandeja e caixas

O caminho de um parafuso tem três paradas: **placa → bandeja → caixa**. A bandeja é a fila
temporária; a caixa é o destino, escolhido pela cor.

As regras ficam em `systems/storage.ts`, como dados puros: seis buracos (`TRAY_CAPACITY`) e uma
**fila de caixas**, cada uma com três espaços (`BOX_CAPACITY`), das quais só
`BOX_SLOTS` (duas) estão na tela. A cena nunca decide sozinha — ela pede uma reserva
(`reserveTraySlot`), recebe as transferências possíveis (`drainTray`) e anima exatamente o que o
modelo respondeu. `objects/tray.ts` e `objects/storageBoxes.ts` só desenham esse estado.

- a fase declara a fila que precisa (`requiredBoxes`: uma caixa por grupo de três parafusos de
  uma cor). A caixa concluída sai da tela e a próxima da fila assume a posição dela, então o
  jogador nunca vê uma caixa que a fase não usa nem fica sem lugar para uma cor que ela usa;
- `reserveTraySlot` marca um buraco **no instante do toque**, antes de qualquer animação, para
  que dois lances nunca ocupem a mesma posição. Se não houver buraco livre, a jogada é a derrota
  e nada é sobrescrito;
- `drainTray` percorre os buracos da esquerda para a direita e move cada parafuso para o primeiro
  espaço livre da caixa visível da sua cor, liberando o buraco. Um parafuso cuja cor ainda está
  na fila — ou cujas caixas estão cheias esperando a conclusão — simplesmente **fica** onde está:
  nada é descartado, ele é guardado até a caixa dele aparecer;
- a caixa que chega a três é concluída (`completeBox`), esvazia-se e a posição recebe a próxima
  caixa da fila; a cena reanima a bandeja em seguida, drenando o que estava esperando.

`systems/levelValidator` usa o **mesmo** módulo para simular a fase inteira e só aceita um
tabuleiro quando existe uma sequência que vence com seis buracos e a fila declarada — por isso
ele também verifica que nenhuma cor aparece fora de um grupo de três e que a fila declarada é
exatamente a que os parafusos pedem.

## Dificuldade: a curva

A progressão inteira mora em um arquivo, `game/difficulty.ts`. O gerador não decide nada sozinho:
ele pede `getDifficulty(fase)` e recebe **alvos** (quantas placas, quantos pregos, quantas cores,
qual a camada mais alta, quanto do tabuleiro deve começar livre), tenta montar um tabuleiro que os
respeite e cai no layout reserva quando não consegue. Ajustar o jogo é mexer nessa curva, nunca no
gerador.

São **seis faixas**, e cada uma começa exatamente na fase em que uma cor nova entra: tutorial
(1–3), fácil (4–6), intermediária (7–10), avançada (11–15), elevada (16–40) e máxima (41+). Estes
são os valores exatos de cada âncora da curva:

| Fase | Faixa          | Cores | Placas | Pregos | Níveis | Livres | Overlap |
| ---- | -------------- | ----- | ------ | ------ | ------ | ------ | ------- |
| 1    | tutorial       | 3     | 3      | 9      | 2      | 85%    | 28      |
| 4    | fácil          | 4     | 4      | 12     | 2      | 79%    | 32      |
| 7    | intermediária  | 5     | 5      | 15     | 3      | 71%    | 36      |
| 11   | avançada       | 6     | 6      | 18     | 3      | 63%    | 40      |
| 16   | elevada        | 7     | 8      | 21     | 3      | 55%    | 44      |
| 24   | elevada        | 7     | 10     | 24     | 4      | 49%    | 48      |
| 40   | elevada        | 7     | 10     | 27     | 4      | 43%    | 52      |
| 70   | máxima         | 7     | 11     | 27     | 5      | 38%    | 56      |

“Níveis” é a contagem de camadas físicas (`maxLayer + 1`, o mesmo número que o relatório imprime) e
“livres” é a fração de pregos que já começa alcançável.

- **Cores:** `COLOR_CURVE` é a tabela completa (3 → 4 → 5 → 6 → 7, em `upTo` 3/6/10/15/∞) e
  `colorsForStage` é a única fonte do número. O gerador pinta o tabuleiro com as **primeiras N
  cores** de `BOX_COLORS` — a paleta destrava em ordem, uma fase nunca usa uma cor que ainda não
  apareceu.
- **Pregos acompanham as cores:** uma cor só existe no tabuleiro através de uma **caixa inteira**
  de três pregos, então `screwTarget` tem um piso (`colors × 3`) e é sempre arredondado para
  caixas inteiras. Por isso a sequência 9 → 12 → 15 → 18 → 21 é obrigatória, e depois de 24 o
  número quase não cresce: dificuldade vem de *arranjo*, não de encher a tela de peças.
- **Arranjo é o que fica difícil:** `overlap` (o quanto uma placa de camada superior precisa
  invadir a de baixo), `accessibleShare` (a fração de pregos que começa alcançável: 85% na fase 1,
  38% na âncora 70), `maxColorRun` (quantas caixas da mesma cor podem sair em série: 3 no tutorial,
  2 a partir da fase 11, 1 na âncora 70) e `colorSkew` (o quanto as cores se desequilibram, o que
  gera as caixas fora de ordem — `boxSwaps`, no máximo 2, é o que obriga o jogador a **esperar na
  bandeja**).
- **Âncoras e interpolação:** a curva é uma lista de âncoras nas fases 1, 4, 7, 11, 16, 24, 40 e
  70; entre duas âncoras os valores são **interpolados linearmente** e arredondados, e depois da
  última a curva fica plana — quem continua jogando ganha variedade (seeds novas), não um
  tabuleiro ilegível. A fase é limitada a `[1, ∞)` e truncada, então `0`, `-7` e `3.7` viram 1, 1
  e 3.
- `stageBand` nomeia a faixa (para o relatório e para a documentação) e `wholeBoxes` é o mesmo
  arredondamento usado pelo gerador.

O teste da curva garante que ela **nunca afrouxa**: de uma fase para a seguinte nenhum eixo pode
diminuir de dificuldade (cores, placas, pregos, camadas, tipos de placa e `overlap` só sobem;
acessibilidade e repetição de cor só descem), e que o número de cores da fase é exatamente o que
`colorsForStage` manda. O quanto disso chega ao tabuleiro de verdade é o que `npm run report`
mede, fase por fase.

## Android (APK)

O jogo roda **em cima do mesmo build**: o [Capacitor](https://capacitorjs.com) copia `dist/` para
dentro do APK e serve esses arquivos de um servidor local do próprio app (`https://localhost`).
Não existe reescrita em Kotlin/Java, não existe segundo tabuleiro e não existe dependência de
servidor: `npm run dev`, o navegador do celular e o app usam o mesmo JavaScript.

| Item | Valor |
|---|---|
| Nome no launcher | Screw Puzzle |
| Identificador | `com.screwpuzzle.game` |
| Orientação | retrato (travada no manifesto) |
| Capacitor | 8.6.3 (`@capacitor/core`, `@capacitor/android`, `@capacitor/cli`) + `@capacitor/app` 8.1.2 |
| `compileSdk` / `targetSdk` / `minSdk` | 36 / 36 / 24 (Android 7 ou superior) |

O app é o **Screw Puzzle**; o **Nail Sort** continua sendo apenas o primeiro jogo do catálogo.

### O que foi adaptado para o celular

Nenhuma regra, física, dificuldade ou geração mudou - o ajuste foi de tela e de plataforma:

- o menu já era DOM com `safe-area-inset-*`, rolagem própria (`overscroll-behavior: contain`),
  cards que viram uma coluna no celular e o card inteiro como área de toque; nada depende de
  *hover* (o `:hover` só acrescenta enfeite no desktop);
- o `.game-host` mede a janela e o Phaser encaixa a área 9:16 (`FIT` + `CENTER_BOTH`), então
  tabuleiro, bandeja e as duas caixas aparecem inteiros em qualquer proporção de tela;
- `touch-action: none` no host do canvas impede que o arrasto do jogo vire rolagem ou zoom do
  sistema, e o toque nos parafusos é o mesmo `GAMEOBJECT_POINTER_DOWN` do desktop;
- o tema Android usa o escuro do projeto (`#0b0e18`) como fundo da janela e da WebView: sem
  clarão branco entre a splash e o menu;
- `capacitor.config.ts` liga o `SystemBars` em `insetsHandling: 'css'`: a página já posiciona tudo
  com `env(safe-area-inset-*)`; numa WebView antiga, sem esse suporte, o próprio Capacitor empurra
  o conteúdo para fora do recorte - nenhum botão fica sob a barra de status ou de gestos;
- `vite.config.ts` publica com caminhos relativos (`base: './'`) e alvo `es2020`, que a WebView de
  aparelhos mais antigos entende.

### Ícone e splash screen

Não há ícone genérico: `scripts/makeAndroidAssets.mjs` desenha os PNGs **a partir do próprio logo
do projeto** (a porca sextavada de `src/app/menu.ts`) nas cores do `style.css`, sem nenhuma
dependência externa. Ele gera:

- `mipmap-*/ic_launcher.png` e `ic_launcher_round.png` (48 a 192 px);
- `mipmap-*/ic_launcher_foreground.png` (108 a 432 px), a camada da frente do ícone adaptativo do
  Android 8+, com a marca dentro da área segura de 66dp;
- `drawable/splash.png` e `drawable-{port,land}-*/splash.png` (320×480 até 1920×1280): o degradê do
  menu com a marca no centro, que é o fundo da janela enquanto a WebView carrega.

Rode `npm run android:assets` sempre que o desenho mudar (e depois de um `npx cap add android`,
que recria a pasta `android/`). O nome no launcher vem de `res/values/strings.xml` (`app_name`).

### Offline

Tudo o que o jogo precisa está dentro do APK: Phaser, o JavaScript, o CSS, a arte (SVG e
primitivas desenhadas em tempo de execução), o ícone e a splash. Não há `@font-face` remoto, áudio
externo nem chamada de API; a única permissão declarada é `INTERNET`, que o Capacitor pede por
padrão (o "servidor" do app é `https://localhost`, servido de dentro do processo, sem rede). O
progresso fica em `localStorage`, guardado pela WebView no aparelho.

### Gerar o APK

```bash
npm run android:apk
```

Isso encadeia `npm run build` (tipos + Vite), `npx cap sync android` e
`android/gradlew.bat assembleDebug`. O arquivo sai em:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

Em macOS/Linux o Gradle é chamado pelo script do próprio projeto e o resultado é o mesmo:
`cd android && ./gradlew assembleDebug`.

Instalar com o aparelho em "Depurar por USB" e autorizado:

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

Sem cabo, copie o `.apk` para o celular e abra-o pelo gerenciador de arquivos (é preciso permitir
"instalar apps desconhecidos" para aquele app). O APK de debug é assinado com a chave de debug do
computador: serve para testar, não para publicar.

### Assinatura e versão de release

O projeto já está preparado: `android/app/build.gradle` assina o release **se** existir
`android/keystore.properties`, e ignora o arquivo quando ele não existe (o release sai sem
assinatura, sem quebrar o build). Nenhuma chave ou senha entra no repositório - `*.jks`,
`*.keystore` e `keystore.properties` estão no `android/.gitignore`.

1. Crie a chave **fora do repositório** e guarde o arquivo e as senhas num gerenciador de senhas;
   sem ela não é possível atualizar o app depois:

   ```bat
   keytool -genkeypair -v -keystore "%USERPROFILE%\keys\screwpuzzle-release.jks" ^
     -alias screwpuzzle -keyalg RSA -keysize 2048 -validity 10000
   ```

2. Crie `android/keystore.properties` (fora do git), apontando para a chave por caminho absoluto
   (barras normais funcionam no Windows):

   ```properties
   storeFile=C:/Users/seu-usuario/keys/screwpuzzle-release.jks
   storePassword=...
   keyAlias=screwpuzzle
   keyPassword=...
   ```

3. Gere o release:

   ```bash
   npm run android:release
   ```

   O resultado é `android/app/build/outputs/apk/release/app-release.apk` (assinado, quando o
   `keystore.properties` existe) ou `app-release-unsigned.apk` (quando não existe).

4. Para atualizar o app depois, **a mesma chave** é obrigatória: `versionCode` precisa aumentar a
   cada envio (hoje `1`, em `android/app/build.gradle`) e `versionName` acompanha a versão
   mostrada (`1.0.0`). Um APK assinado com outra chave só instala depois de desinstalar o anterior
   - e desinstalar apaga o progresso salvo do jogador.

## Quais são os testes

A verificação roda em Node, sem navegador (`npx vitest run`). As specs cobrem:

- **gerador e validador**: mesma seed gera o mesmo tabuleiro, todo tabuleiro gerado é aceito
  pelo validador em todas as faixas, placas dentro da área jogável, ordem por camada, layout
  reserva válido (e que nunca lança exceção, em nenhuma fase), a curva de dificuldade aparecendo
  no tabuleiro, **exatamente** as cores que a fase destrava e só caixas inteiras de três pregos
  (`pregos % 3 === 0` e uma caixa declarada por grupo);
- **acessibilidade**: placa de camada superior bloqueia, placa caída não bloqueia, prego da
  frente bloqueia quem está atrás, o de cima é alcançável, remover o de cima libera o de baixo;
- **bandeja e caixas**: seis buracos, reserva imediata sem reutilizar posição, derrota com a
  bandeja cheia, transferência para a caixa visível da cor, liberação do buraco, conclusão e
  troca pela próxima caixa da fila, parafuso esperando a caixa da sua cor, reinício com
  armazenamento limpo;
- **validador de fase**: fase declarada com caixa que ninguém preenche, cor que não fecha um
  grupo de três, parafusos esperando a caixa que ainda está na fila, derrota por bandeja cheia,
  fase de uma cor só drenada caixa após caixa, ordem de remoção reproduzida com as mesmas regras
  da cena (prova de que cada passo é legal), parafuso enterrado só depois da placa de cima;
- **layout**: a bandeja fica abaixo do chão, dentro da tela, com seis buracos uniformes e sem
  invadir a área jogável; as duas caixas ficam acima do tabuleiro, centralizadas, com a mesma
  largura da bandeja e cada espaço dentro da sua caixa.
- **catálogo e navegação**: o registro começa com o Nail Sort como único jogo disponível, todo
  jogo tem id único e id válido como rota, nenhum card sai sem nome/descrição/cor, jogo não
  lançado fica fora da lista jogável, e a rota lê `#/`, `#/<id>`, hashes com caminho sobrando e
  ids escapados (e escreve um hash que ela mesma lê de volta);
- **botão Voltar do Android**: com a pergunta de sair na tela o Voltar responde "não", dentro de um
  jogo ele nunca minimiza o app (abre a confirmação), e no menu a pressão volta para o Android.

O relatório do gerador sai com `npm run report` (128 fases espalhadas por todas as faixas: quantas
saem do gerador, quantas caem no layout reserva, tentativas por fase, tempo por fase e quantas
fases travariam a bandeja de seis buracos — hoje, zero). O jogo em si é validado no navegador com
`npm run dev` e no celular com o APK do `npm run android:apk`.

## Próximos passos

- Novos níveis e seleção de fase dentro do Nail Sort.
- Animações de conclusão por placa e som.
- Novos jogos no catálogo (basta registrar: ver "Como registrar um jogo novo").

