# A product of the factory

[The factory](https://github.com/tjgionet/minimum-viable-factory) builds this product from outcomes its owner approves. What it does is in `prd/`, and `graph.md` lists its jobs.

## What this product must keep

Whatever its outcomes say, it must keep:

- the [enterprise requirements](https://github.com/tjgionet/minimum-viable-factory/tree/main/enterprise)
- the [factory's decisions](https://github.com/tjgionet/minimum-viable-factory/tree/main/adr) that have a line `Binds: products`

The factory checks this repository's `main` against them. They are changed there, not here. To be excused from an enterprise requirement for a time, the owner answers it in the factory's console.

## The trial

A page to try the resonance guide before any of its rules are locked: it listens through the microphone and plays the pitch it hears. Turn the speaker down, then:

```sh
npm ci
npm start    # then open http://localhost:4173 on the same computer
```

It is not the product yet. It does not cover Bluetooth pairing or lost connections, or the Raspberry Pi.
