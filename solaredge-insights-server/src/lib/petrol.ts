import { readFile } from 'node:fs/promises';
import app from '@adonisjs/core/services/app';
import env from '#start/env';
import { petrolValidator } from '#validators/petrol';
import { validateInput } from './validate_input.js';

export interface PetrolComparison {
  electricCar: { name: string; kWhPer100Km: number };
  petrolCar: { name: string; litresPer100Km: number };
  prices: Array<{ month: string; dollarsPerLitre: number }>;
}

export async function loadPetrol(): Promise<PetrolComparison | null> {
  const file = env.get('PETROL_FILE');
  if (!file) return null;
  const petrol = await validateInput(petrolValidator, JSON.parse(await readFile(app.makePath(file), 'utf8')));
  return { ...petrol, prices: petrol.prices.toSorted((a, b) => a.month.localeCompare(b.month)) };
}

export function getPetrolCost({ electricCar, petrolCar, prices }: PetrolComparison, kWh: number, day: string): number {
  const month = day.slice(0, 7);
  const { dollarsPerLitre } = prices.findLast((price) => price.month <= month) ?? prices[0];
  return (kWh / electricCar.kWhPer100Km) * petrolCar.litresPer100Km * dollarsPerLitre;
}
