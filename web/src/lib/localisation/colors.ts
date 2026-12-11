export let colors: Record<string, string> = {
  Y: '#ffd24a',
  G: '#4fd14f',
  R: '#ff5252',
  B: '#6ea8ff',
  W: '#ffffff',
  T: '#e6dcc4',
  O: '#ff9f3a',
  l: '#b9b9b9',
  g: '#9a9a9a',
  b: '#202020',
  P: '#c88cff',
  M: '#ff80c0',
  J: '#ffb070',
  C: '#5fd7ff',
  K: '#d0a060',
  V: '#b07cff',
  E: '#4fd1c5',
  L: '#d4b483',
  S: '#ff7070',
  U: '#9ecbff',
  '0': '#ffffff'
};

export function setColors(colorMap: Record<string, string>) {
  colors = Object.assign({}, colors, colorMap);
}
