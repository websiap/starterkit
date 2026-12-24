import { describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { Car } from './contract'
import { carBody, errorOf, newCar, office, withSql } from './test-kit'

const CARS = '/api/admin/armada/cars'

describe('cars (SPEC 9)', () => {
  it('TC-03: a plate that differs only in capitals or spaces is taken; seats have limits', async () => {
    const o = await office()
    const car = await newCar(o, { plate: ' b 1234  xy ' })
    expect(car).toMatchObject({ plate: 'B 1234 XY', seats: 7, fuel: 'bensin', features: ['AC'], available: true })
    for (const plate of ['b 1234 XY', 'B1234XY', 'b1 23 4xy']) expect(await errorOf(await o.post(CARS, carBody({ plate })))).toEqual({ status: 409, error: 'Nomor polisi sudah dipakai mobil lain.' })
    // Its own plate may be written anew, and the database refuses a second one by itself.
    expect(await (await o.put(`${CARS}/${car.id}`, carBody({ plate: 'b1234xy' }))).json()).toMatchObject({ plate: 'B1234XY' })
    await expect(withSql((sql) => sql.exec("INSERT INTO armada_cars (name, plate, seats, created_at) VALUES ('X', 'B 12 34 XY', 4, '2027-01-01T00:00:00.000Z')").toArray())).rejects.toThrow('UNIQUE')
    for (const seats of [0, 61, 2.5, '7']) expect(await errorOf(await o.post(CARS, carBody({ plate: 'B 1', seats })))).toEqual({ status: 400, error: 'Jumlah kursi harus 1 sampai 60.' })
    expect(await errorOf(await o.post(CARS, carBody({ name: ' ' })))).toEqual({ status: 400, error: 'Nama wajib diisi.' })
    expect(await errorOf(await o.post(CARS, carBody({ plate: ' ' })))).toEqual({ status: 400, error: 'Nomor polisi wajib diisi.' })
    for (const over of [{ fuel: 'air' }, { features: ['Sauna'] }, { features: 'AC' }, { available: 1 }]) expect((await o.post(CARS, carBody({ plate: 'B 1', ...over }))).status).toBe(400)
  })

  it('changes a car, keeping its own plate, and lists with search and filter', async () => {
    const o = await office()
    const car = await newCar(o)
    const other = await newCar(o, { name: 'Innova', plate: 'D 9 AB', fuel: null, features: [] })
    expect((await o.put(`${CARS}/${car.id}`, carBody({ name: 'Avanza baru', available: false }))).status).toBe(200)
    expect((await o.put(`${CARS}/${other.id}`, carBody())).status).toBe(409)
    expect((await o.put(`${CARS}/999`, carBody({ plate: 'X 1' }))).status).toBe(404)
    const names = async (query: string) => (await (await o.get(`${CARS}${query}`)).json<ListPage<Car>>()).items.map((item) => item.name)
    expect(await names('')).toEqual(['Avanza baru', 'Innova'])
    expect(await names('?q=d9')).toEqual(['Innova'])
    expect(await names('?available=no')).toEqual(['Avanza baru'])
  })

  it('deletes a car nobody booked, and is closed to employees', async () => {
    const o = await office()
    const car = await newCar(o)
    const { cookie } = await o.employee('rina')
    expect((await o.get(CARS, cookie)).status).toBe(403)
    expect((await o.del(`${CARS}/${car.id}`, cookie)).status).toBe(403)
    expect((await o.del(`${CARS}/${car.id}`)).status).toBe(200)
    expect((await o.del(`${CARS}/${car.id}`)).status).toBe(404)
  })
})
