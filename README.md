# A product of the factory

[The factory](https://github.com/tjgionet/minimum-viable-factory) builds this product from outcomes its owner approves. What it does is in `prd/`, and `graph.md` lists its jobs.

## What this product must keep

Whatever its outcomes say, it must keep:

- the [enterprise requirements](https://github.com/tjgionet/minimum-viable-factory/tree/main/enterprise)
- the [factory's decisions](https://github.com/tjgionet/minimum-viable-factory/tree/main/adr) that have a line `Binds: products`

The factory checks this repository's `main` against them. They are changed there, not here. To be excused from an enterprise requirement for a time, the owner answers it in the factory's console.

## Run it

It listens through the microphone, finds the pitch the voices hold, and plays it. Turn the speaker down, then:

```sh
npm ci
npm start    # then open http://localhost:4173 on the same computer
```

A browser gives a page the microphone only on `localhost` or over https.

## Run it on a Raspberry Pi, from a phone

It needs Raspberry Pi OS with its desktop (for Chromium, Python, PipeWire and NetworkManager), a USB microphone, and a speaker by cable or Bluetooth. From this folder, with the Pi's own user and name:

```sh
node pi/build.ts out                          # everything the Pi needs, as plain files
scp -r out user@raspberrypi.local:resonance-phone    # the folder must not be there yet
```

Then on the Pi:

```sh
mkdir -p ~/.config/systemd/user && cp ~/resonance-phone/resonance-guide.service ~/.config/systemd/user/
sudo ~/resonance-phone/network.sh setup       # starts it with the Pi, and makes the Pi's own Wi-Fi where it knows none
~/resonance-phone/start.sh
```

On the phone, open port 8080 of the Pi. The PIN is in `~/resonance-phone/pin`.
