/**
 * DOM の組み立てと描画。ここはゲームのルールを一切知らない。
 * 与えられた ViewModel をそのまま画面に写すだけ。
 */
import { BOARD_SIZE, type Square } from '../core/index.ts';
import { applyTranslations, t } from '../i18n/index.ts';
import { ICON } from './icons.ts';
import { pieceKanji, pieceRoman } from './labels.ts';

/** 1マスの表示内容。 */
export interface CellView {
  readonly piece: Square;
  /** 選択中の駒 */
  readonly selected: boolean;
  /** 移動できる／打てるマス */
  readonly target: boolean;
  /** プレビュー: 何段目で裏返るか（1始まり）。裏返らないなら null */
  readonly flipLevel: number | null;
  /** ここに打つと何枚裏返るか。0 or null なら出さない */
  readonly gain: number | null;
  /** 直前のアニメーションで裏返ったばかりか */
  readonly justFlipped: boolean;
  /** 直前の着手マスか */
  readonly last: boolean;
  /** 自分の玉に隣接していて寝返らない駒か */
  readonly guarded: boolean;
  /** 狙われている玉か（王手がかかっている） */
  readonly inCheck: boolean;
}

export interface HandChipView {
  readonly piece: 'P' | 'R' | 'B';
  readonly count: number;
  readonly selected: boolean;
  readonly enabled: boolean;
}

export interface ViewModel {
  readonly cells: readonly CellView[];
  readonly hands: Readonly<Record<'sente' | 'gote', readonly HandChipView[]>>;
  readonly turnLabel: string;
  readonly turnColor: 'sente' | 'gote';
  readonly hint: string;
  readonly counts: string;
  /** 盤上の駒数に占める先手の割合（0〜1）。勢力図のバーに使う */
  readonly share: number;
  readonly confirmLabel: string | null;
  readonly canUndo: boolean;
  readonly canPass: boolean;
  readonly canResign: boolean;
  readonly animateOn: boolean;
  readonly muted: boolean;
  readonly langLabel: string;
  /** オンライン対戦の持ち時間表示（していないときは null） */
  readonly clock: Readonly<Record<'sente' | 'gote', string>> | null;
  /** 対局者の名前（オンライン対戦のときだけ） */
  readonly names: Readonly<Record<'sente' | 'gote', string>> | null;
  /** マッチング中などの案内。無ければ null */
  readonly banner: string | null;
  readonly mode: OpponentMode;
  /** AI が考えているあいだ true */
  readonly thinking: boolean;
}

/** 対戦相手。local = 同じ端末で2人。 */
export type OpponentMode = 'local' | 'easy' | 'normal' | 'hard' | 'online';

export const OPPONENT_MODES: readonly OpponentMode[] = [
  'local',
  'easy',
  'normal',
  'hard',
  'online',
];

export interface ViewHandlers {
  onCell(row: number, col: number): void;
  onHand(owner: 'sente' | 'gote', piece: 'P' | 'R' | 'B'): void;
  onConfirm(): void;
  onUndo(): void;
  onPass(): void;
  onResign(): void;
  onToggleAnimate(): void;
  onRematch(): void;
  onMode(mode: OpponentMode): void;
  onHelp(): void;
  onToggleMute(): void;
  onToggleLang(): void;
  onRanking(): void;
  onShare(): void;
}

const HAND_ORDER: readonly ('P' | 'R' | 'B')[] = ['P', 'R', 'B'];

export class View {
  private readonly cells: HTMLButtonElement[] = [];
  private readonly handSlots: Record<'sente' | 'gote', HTMLDivElement>;
  private readonly statusTurn: HTMLSpanElement;
  private readonly statusHint: HTMLSpanElement;
  private readonly statusCounts: HTMLSpanElement;
  private readonly confirmButton: HTMLButtonElement;
  private readonly undoButton: HTMLButtonElement;
  private readonly passButton: HTMLButtonElement;
  private readonly resignButton: HTMLButtonElement;
  private readonly animateButton: HTMLButtonElement;
  private readonly muteButton: HTMLButtonElement;
  private readonly modeBar: HTMLDivElement;
  private readonly chainBanner: HTMLDivElement;
  private readonly overlay: HTMLDivElement;
  private root!: HTMLElement;

  constructor(root: HTMLElement, private readonly handlers: ViewHandlers) {
    root.innerHTML = `
      <header class="topbar">
        <h1>
          <span data-i18n="app.title"></span>
          <span class="subtitle" data-i18n="app.subtitle"></span>
        </h1>
        <span class="topbar__buttons">
          <button class="ghost" data-role="help" data-i18n="action.help"></button>
          <button class="ghost" data-role="ranking" data-i18n="action.ranking"></button>
          <button class="ghost icon" data-role="share" data-i18n-label="action.copyKifu">${ICON.copy}</button>
          <button class="ghost icon" data-role="lang"></button>
          <button class="ghost icon" data-role="mute"></button>
          <button class="ghost icon" data-role="animate"></button>
        </span>
      </header>
      <section class="hand hand--gote">
        <span class="hand__label" data-role="hand-label-gote"></span>
        <div class="hand__pieces" data-role="hand-gote"></div>
        <span class="clock" data-role="clock-gote" hidden></span>
      </section>
      <p class="banner" data-role="banner" hidden></p>
      <div class="board-wrap">
        <div class="board" data-role="board"></div>
      </div>
      <div class="balance" data-role="balance" aria-hidden="true">
        <span class="balance__fill"></span>
      </div>
      <section class="hand hand--sente">
        <span class="hand__label" data-role="hand-label-sente"></span>
        <div class="hand__pieces" data-role="hand-sente"></div>
        <span class="clock" data-role="clock-sente" hidden></span>
      </section>
      <p class="status">
        <span class="status__turn" data-role="turn"></span>
        <span class="status__hint" data-role="hint"></span>
        <span class="status__counts" data-role="counts"></span>
        <button class="confirm" data-role="confirm" hidden></button>
      </p>
      <div class="modes" data-role="modes"></div>
      <div class="actions">
        <button data-role="undo" data-i18n="action.undo"></button>
        <button data-role="pass" data-i18n="action.pass"></button>
        <button class="danger" data-role="resign" data-i18n="action.resign"></button>
      </div>
      <div class="chain-banner" data-role="chain" hidden></div>
      <div class="overlay" data-role="overlay" hidden>
        <div class="overlay__card">
          <p class="overlay__title" data-role="result-title"></p>
          <p class="overlay__reason" data-role="result-reason"></p>
          <p class="overlay__stats" data-role="result-stats"></p>
          <button data-role="rematch" data-i18n="action.rematch"></button>
        </div>
      </div>
    `;

    const board = this.query<HTMLDivElement>(root, 'board');
    board.style.gridTemplateColumns = `repeat(${BOARD_SIZE}, 1fr)`;
    for (let row = 0; row < BOARD_SIZE; row += 1) {
      for (let col = 0; col < BOARD_SIZE; col += 1) {
        const cell = document.createElement('button');
        cell.className = 'cell';
        cell.type = 'button';
        cell.addEventListener('click', () => this.handlers.onCell(row, col));
        board.append(cell);
        this.cells.push(cell);
      }
    }

    this.handSlots = {
      sente: this.query<HTMLDivElement>(root, 'hand-sente'),
      gote: this.query<HTMLDivElement>(root, 'hand-gote'),
    };
    this.statusTurn = this.query<HTMLSpanElement>(root, 'turn');
    this.statusHint = this.query<HTMLSpanElement>(root, 'hint');
    this.statusCounts = this.query<HTMLSpanElement>(root, 'counts');
    this.confirmButton = this.query<HTMLButtonElement>(root, 'confirm');
    this.undoButton = this.query<HTMLButtonElement>(root, 'undo');
    this.passButton = this.query<HTMLButtonElement>(root, 'pass');
    this.resignButton = this.query<HTMLButtonElement>(root, 'resign');
    this.animateButton = this.query<HTMLButtonElement>(root, 'animate');
    this.muteButton = this.query<HTMLButtonElement>(root, 'mute');
    this.modeBar = this.query<HTMLDivElement>(root, 'modes');
    for (const mode of OPPONENT_MODES) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.mode = mode;
      button.dataset.i18n = `mode.${mode}`;
      button.addEventListener('click', () => this.handlers.onMode(mode));
      this.modeBar.append(button);
    }
    this.chainBanner = this.query<HTMLDivElement>(root, 'chain');
    this.overlay = this.query<HTMLDivElement>(root, 'overlay');

    this.confirmButton.addEventListener('click', () => this.handlers.onConfirm());
    this.undoButton.addEventListener('click', () => this.handlers.onUndo());
    this.passButton.addEventListener('click', () => this.handlers.onPass());
    this.resignButton.addEventListener('click', () => this.handlers.onResign());
    this.animateButton.addEventListener('click', () => this.handlers.onToggleAnimate());
    this.muteButton.addEventListener('click', () => this.handlers.onToggleMute());
    this.query<HTMLButtonElement>(root, 'lang').addEventListener('click', () =>
      this.handlers.onToggleLang(),
    );
    this.query<HTMLButtonElement>(root, 'ranking').addEventListener('click', () =>
      this.handlers.onRanking(),
    );
    this.query<HTMLButtonElement>(root, 'share').addEventListener('click', () =>
      this.handlers.onShare(),
    );
    this.root = root;
    applyTranslations(root);
    this.query<HTMLButtonElement>(root, 'rematch').addEventListener('click', () =>
      this.handlers.onRematch(),
    );
    this.query<HTMLButtonElement>(root, 'help').addEventListener('click', () =>
      this.handlers.onHelp(),
    );
  }

  private query<T extends HTMLElement>(root: HTMLElement, role: string): T {
    const element = root.querySelector<T>(`[data-role="${role}"]`);
    if (!element) throw new Error(`テンプレートに [data-role="${role}"] がありません`);
    return element;
  }

  render(model: ViewModel): void {
    applyTranslations(this.root);
    for (const owner of ['sente', 'gote'] as const) {
      const label = this.root.querySelector<HTMLElement>(`[data-role="hand-label-${owner}"]`);
      if (label) {
        label.innerText = model.names
          ? `${model.names[owner]}\n${t(`color.${owner}`)}`
          : t('hand.label', { color: t(`color.${owner}`) });
      }
    }

    model.cells.forEach((cellView, index) => {
      const cell = this.cells[index];
      if (!cell) return;
      this.renderCell(cell, cellView);
    });

    for (const owner of ['sente', 'gote'] as const) {
      this.renderHand(this.handSlots[owner], owner, model.hands[owner]);
    }

    this.statusTurn.textContent = model.turnLabel;
    this.statusTurn.dataset.turn = model.turnColor;
    this.statusTurn.dataset.thinking = String(model.thinking);
    this.statusHint.textContent = model.hint;
    this.statusCounts.textContent = model.counts;

    const balance = this.root.querySelector<HTMLElement>('[data-role="balance"]');
    const fill = balance?.firstElementChild as HTMLElement | undefined;
    if (fill) fill.style.width = `${(model.share * 100).toFixed(1)}%`;

    for (const owner of ['sente', 'gote'] as const) {
      const clock = this.root.querySelector<HTMLElement>(`[data-role="clock-${owner}"]`);
      if (clock) {
        clock.hidden = model.clock === null;
        if (model.clock) {
          clock.textContent = model.clock[owner];
          clock.dataset.active = String(model.turnColor === owner);
        }
      }
    }

    const banner = this.root.querySelector<HTMLElement>('[data-role="banner"]');
    if (banner) {
      banner.hidden = model.banner === null;
      banner.textContent = model.banner ?? '';
      banner.dataset.danger = String(model.banner === t('hint.inCheck'));
    }

    this.confirmButton.hidden = model.confirmLabel === null;
    if (model.confirmLabel !== null) this.confirmButton.textContent = model.confirmLabel;

    this.undoButton.disabled = !model.canUndo;
    this.passButton.disabled = !model.canPass;
    this.resignButton.disabled = !model.canResign;
    this.setToggle(this.animateButton, model.animateOn, ICON.effectsOn, ICON.effectsOff,
      t(model.animateOn ? 'toggle.animateOn' : 'toggle.animateOff'));
    this.setToggle(this.muteButton, !model.muted, ICON.soundOn, ICON.soundOff,
      t(model.muted ? 'toggle.soundOff' : 'toggle.soundOn'));
    this.query<HTMLButtonElement>(this.root, 'lang').textContent = model.langLabel;

    for (const button of this.modeBar.querySelectorAll<HTMLButtonElement>('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === model.mode));
      button.disabled = model.thinking;
    }
  }

  private renderCell(cell: HTMLButtonElement, view: CellView): void {
    const { piece } = view;
    const existing = cell.firstElementChild as HTMLElement | null;

    if (!piece) {
      if (existing) existing.remove();
    } else {
      const tile = existing ?? document.createElement('span');
      if (!existing) {
        tile.className = 'cell__piece';
        cell.append(tile);
      }
      const kanji = pieceKanji(piece.type);
      if (tile.textContent !== kanji) tile.textContent = kanji;
      const roman = pieceRoman(piece.type);
      if (roman === null) tile.removeAttribute('data-roman');
      else tile.dataset.roman = roman;
      tile.dataset.owner = piece.owner;
      tile.dataset.promoted = String(piece.type.startsWith('+'));
      tile.dataset.guarded = String(view.guarded);
    }

    this.toggleAttr(cell, 'data-selected', view.selected ? 'true' : null);
    this.toggleAttr(cell, 'data-target', view.target ? 'true' : null);
    this.toggleAttr(cell, 'data-occupied', view.target && piece ? 'true' : null);
    this.toggleAttr(cell, 'data-flip', view.flipLevel === null ? null : String(view.flipLevel));
    this.toggleAttr(cell, 'data-gain', view.gain ? `+${view.gain}` : null);
    this.toggleAttr(cell, 'data-just-flipped', view.justFlipped ? 'true' : null);
    this.toggleAttr(cell, 'data-last', view.last ? 'true' : null);
    this.toggleAttr(cell, 'data-check', view.inCheck ? 'true' : null);
  }

  private toggleAttr(element: HTMLElement, name: string, value: string | null): void {
    if (value === null) element.removeAttribute(name);
    else if (element.getAttribute(name) !== value) element.setAttribute(name, value);
  }

  private renderHand(
    slot: HTMLDivElement,
    owner: 'sente' | 'gote',
    chips: readonly HandChipView[],
  ): void {
    const visible = chips.filter((chip) => chip.count > 0);
    if (visible.length === 0) {
      slot.innerHTML = `<span class="hand__empty">${t('hand.empty')}</span>`;
      return;
    }

    slot.replaceChildren(
      ...HAND_ORDER.flatMap((piece) => {
        const chip = visible.find((candidate) => candidate.piece === piece);
        if (!chip) return [];
        const button = document.createElement('button');
        button.className = 'chip';
        button.type = 'button';
        button.disabled = !chip.enabled;
        button.setAttribute('aria-pressed', String(chip.selected));
        const roman = pieceRoman(piece);
        button.innerHTML =
          `<span class="chip__kanji"${roman ? ` data-roman="${roman}"` : ''}>` +
          `${pieceKanji(piece)}</span>` +
          `<span class="chip__count">${chip.count}</span>`;
        button.addEventListener('click', () => this.handlers.onHand(owner, piece));
        return [button];
      }),
    );
  }

  /** 見せ場のときだけ出す演出。連鎖が続いたか、一度に大量に寝返らせたとき。 */
  showChainBanner(chainCount: number, flips: number): void {
    const text =
      chainCount >= 3
        ? t('chain.banner', { count: chainCount })
        : t('chain.bannerFlips', { count: flips });
    this.chainBanner.innerHTML = `<span>${text}</span>`;
    this.chainBanner.hidden = false;
    window.setTimeout(() => {
      this.chainBanner.hidden = true;
    }, 700);
  }

  /** 入・切を切り替えるアイコンのボタン。絵が変わるときだけ中身を差し替える */
  private setToggle(button: HTMLButtonElement, on: boolean, iconOn: string, iconOff: string, label: string): void {
    const state = on ? 'on' : 'off';
    if (button.dataset.state !== state) {
      button.dataset.state = state;
      button.innerHTML = on ? iconOn : iconOff;
    }
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-label', label);
    button.title = label;
  }

  showResult(title: string, reason: string, stats: string): void {
    this.overlay.querySelector('[data-role="result-title"]')!.textContent = title;
    this.overlay.querySelector('[data-role="result-reason"]')!.textContent = reason;
    this.overlay.querySelector('[data-role="result-stats"]')!.textContent = stats;
    this.overlay.hidden = false;
  }

  hideResult(): void {
    this.overlay.hidden = true;
  }
}
