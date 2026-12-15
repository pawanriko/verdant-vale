declare module 'fastnoise-lite' {
  export default class FastNoiseLite {
    constructor(seed:number);
    GetNoise(x:number,y:number):number;
  }
}
