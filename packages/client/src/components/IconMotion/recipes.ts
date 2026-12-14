/** All parts share a clock and return to rest, even if the pointer stays on the control. */
interface Part {
  selector: string;
  frames: Keyframe[];
  origin?: string;
}

const p = (...indices: number[]) => indices.map((i) => `:scope > :nth-child(${i})`).join(', ');
const center = '12px 12px';

/** A window within the gesture, so one part can answer another without a separate timer. */
function pulse(selector: string, transform: string, origin?: string, [start, end] = [0, 1]): Part {
  return {
    selector,
    origin,
    frames: [
      { transform: 'none', offset: start },
      { transform, offset: start + (end - start) * 0.44 },
      { transform: 'none', offset: end },
    ],
  };
}

// The plugs pull together. Shorten the span of the cord by the same amount at each end.
const cable = [
  pulse(p(5, 6, 7), 'translateX(1.4px)'),
  pulse(p(3), 'scaleX(0.8)', center),
  pulse(p(1, 2, 4), 'translateX(-1.4px)'),
];

export const recipes: Readonly<Record<string, readonly Part[]>> = {
  'panel-left-open': [
    pulse(p(2), 'translateX(2px)'),
    pulse(p(3), 'translateX(1px)', undefined, [0.12, 1]),
  ],
  'panel-left-close': [
    pulse(p(2), 'translateX(-2px)'),
    pulse(p(3), 'translateX(-1px)', undefined, [0.12, 1]),
  ],
  'square-pen': [
    {
      selector: p(2),
      origin: '8px 16px',
      frames: [
        { transform: 'none' },
        { transform: 'translate(-1px, -1px) rotate(-5deg)' },
        { transform: 'translate(1.5px, 0.5px) rotate(4deg)' },
        { transform: 'none' },
      ],
    },
  ],
  search: [pulse(':scope > *', 'rotate(11deg)', '20px 20px')],
  store: [pulse(p(3), 'scaleX(0.56)', '9px 22px')],
  'messages-square': [
    pulse(p(1), 'scale(1.14)', '2px 15px', [0, 0.72]),
    pulse(p(2), 'scale(1.14)', '22px 22px', [0.28, 1]),
  ],
  folders: [pulse(p(1), 'skewX(-7deg) scaleY(0.86)', '6px 17px')],
  shapes: [
    pulse(p(2), 'translateY(-2px)', undefined, [0, 0.65]),
    pulse(p(1), 'translateY(-2px)', undefined, [0.18, 0.83]),
    pulse(p(3), 'translateY(-2px)', undefined, [0.35, 1]),
  ],
  bot: [pulse(p(5, 6), 'scaleY(0.16)', '12px 14px', [0.12, 0.84])],
  blocks: [
    pulse(p(2), 'translateY(3px)', undefined, [0, 0.8]),
    pulse(p(1), 'scaleY(0.92)', '10px 22px', [0.24, 1]),
  ],
  paperclip: [pose(':scope > path', ['none', 'translate(-0.8px, 0.8px) rotate(-12deg)', 'none'])],
  'chart-no-axes-column-increasing': [
    pose(p(1), ['scaleY(1)', 'scaleY(0.65)', 'scaleY(1)'], '12px 20px'),
    pose(p(2), ['scaleY(1)', 'scaleY(0.8)', 'scaleY(1)'], '12px 20px'),
  ],
  'chart-column': [
    pose(p(2), ['scaleY(1)', 'scaleY(0.6)', 'scaleY(1)'], '18px 17px'),
    pose(p(3), ['scaleY(1)', 'scaleY(0.8)', 'scaleY(1)'], '13px 17px'),
    pose(p(4), ['scaleY(1)', 'scaleY(1.3)', 'scaleY(1)'], '8px 17px'),
  ],
  bookmark: [
    {
      selector: ':scope > path',
      origin: '12px 3px',
      duration: 720,
      frames: [
        { transform: 'scaleY(1)', offset: 0 },
        { transform: 'scaleY(0.84)', offset: 0.36 },
        { transform: 'scaleY(1.05)', offset: 0.76 },
        { transform: 'scaleY(1)', offset: 1 },
      ],
    },
  ],
  'sliders-horizontal': [
    pose(p(7), ['none', 'translateX(-3px)', 'none']),
    pose(p(1), ['scaleX(1)', 'scaleX(1.4286)', 'scaleX(1)'], '21px 4px'),
    pose(p(2), ['scaleX(1)', 'scaleX(0.5714)', 'scaleX(1)'], '3px 4px'),
    pose(p(8), ['none', 'translateX(4px)', 'none']),
    pose(p(3), ['scaleX(1)', 'scaleX(0.5556)', 'scaleX(1)'], '21px 12px'),
    pose(p(4), ['scaleX(1)', 'scaleX(1.8)', 'scaleX(1)'], '3px 12px'),
    pose(p(9), ['none', 'translateX(-2px)', 'none']),
    pose(p(5), ['scaleX(1)', 'scaleX(1.4)', 'scaleX(1)'], '21px 20px'),
    pose(p(6), ['scaleX(1)', 'scaleX(0.7778)', 'scaleX(1)'], '3px 20px'),
  ],
  // One shot: slide out on the owner's spring, then spring back so the icon ends as it rests.
  folders: [
    {
      selector: p(1),
      duration: 1000,
      frames: [
        { transform: 'translate(0px, 0px)', easing: foldersSpring },
        { transform: 'translate(-2px, 2px)', easing: foldersSpring },
        { transform: 'translate(0px, 0px)' },
      ],
    },
    {
      selector: p(2),
      origin: '10px 14.5px',
      duration: 1000,
      frames: [
        { transform: 'translate(0px, 0px) scale(1)', opacity: 1, easing: foldersSpring },
        { transform: 'translate(2px, -2px) scale(0.9)', opacity: 0, easing: foldersSpring },
        { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
      ],
    },
  ],
  // A relay: the first node hands off, the connector dims while the signal crosses, the second node takes it.
  workflow: [
    pulse(p(1), 'scale(1.25)', '7px 7px', [0, 0.7]),
    pulse(p(3), 'scale(1.25)', '17px 17px', [0.3, 1]),
  ],
  'book-open': [pulse(':scope > path', 'rotate(-8deg)', '12px 21px')],
  bookmark: [pulse(p(1), 'scaleY(0.84)', '12px 3px')],
  // Move the middle slider with both halves of its track anchored to the outer edges.
  'sliders-horizontal': [
    pulse(p(3), 'scaleX(0.67)', '21px 12px'),
    pulse(p(4), 'scaleX(1.6)', '3px 12px'),
    pulse(p(8), 'translateX(3px)'),
  ],
  cable,
  'chart-no-axes-column': [
    pulse(p(3), 'scaleY(1.5)', '6px 20px', [0, 0.64]),
    pulse(p(2), 'scaleY(1.16)', '12px 20px', [0.18, 0.82]),
    pulse(p(1), 'scaleY(1.3)', '18px 20px', [0.36, 1]),
  ],
  'arrow-right-to-line': [pulse(p(1, 2), 'scaleX(0.8)', '3px 12px')],

  usage: [pulse(':scope > svg > circle', 'scale(0.86)', '10px 10px')],
  avatar: [pulse(p(1), 'translateY(-1px) scale(1.06)')],
  'circle-question-mark': [
    pulse(p(2), 'translateY(-1.5px)'),
    pulse(p(3), 'translateY(-2px)', undefined, [0.2, 1]),
  ],
  files: [pulse(p(1, 2), 'rotate(10deg)', '7px 18px')],
  'custom-gear': [pulse(':scope > path', 'rotate(-24deg)', center)],
  'log-out': [pulse(p(1, 2), 'translateX(-2.5px) scale(0.9)', '9px 12px')],
  'life-buoy': [pulse(':scope > *', 'scaleY(0.84) rotate(-8deg)', center)],
  keyboard: [pulse(p(7), 'translateY(1.75px)', undefined, [0, 0.8])],
  scale: [pulse(p(1, 2, 5), 'translateY(-2px)')],
  'shield-check': [pulse(p(1), 'scale(0.87)', center)],
};
