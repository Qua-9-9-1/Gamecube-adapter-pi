#![no_std]
#![no_main]

mod joybus;
mod usb_switch;

use embedded_hal::digital::v2::OutputPin;
use hal::gpio::{FunctionPio0, PullUp};
use hal::pac;
use hal::pio::PIOExt;
use joybus::{ControllerPort, JoybusPort};
use panic_halt as _;
use rp2040_hal as hal;
use usb_device::class_prelude::*;
use usb_device::device::UsbRev;
use usb_device::prelude::*;
use usb_switch::{WupClass, WupReport};

#[link_section = ".boot2"]
#[used]
pub static BOOT2: [u8; 256] = rp2040_boot2::BOOT_LOADER_GENERIC_03H;
const PORT_PINS: [u8; 4] = [6, 4, 2, 0];
const MAX_FAILED_POLLS: u8 = 10;

#[hal::entry]
fn main() -> ! {
    let mut pac = pac::Peripherals::take().unwrap();
    let _core = pac::CorePeripherals::take().unwrap();

    let mut watchdog = hal::Watchdog::new(pac.WATCHDOG);
    let clocks = hal::clocks::init_clocks_and_plls(
        12_000_000,
        pac.XOSC,
        pac.CLOCKS,
        pac.PLL_SYS,
        pac.PLL_USB,
        &mut pac.RESETS,
        &mut watchdog,
    )
    .ok()
    .unwrap();

    let sio = hal::Sio::new(pac.SIO);
    let pins = hal::gpio::Pins::new(
        pac.IO_BANK0,
        pac.PADS_BANK0,
        sio.gpio_bank0,
        &mut pac.RESETS,
    );

    let _gp0 = pins.gpio0.reconfigure::<FunctionPio0, PullUp>();
    let _gp1 = pins.gpio2.reconfigure::<FunctionPio0, PullUp>();
    let _gp2 = pins.gpio4.reconfigure::<FunctionPio0, PullUp>();
    let _gp3 = pins.gpio6.reconfigure::<FunctionPio0, PullUp>();

    let (mut pio, sm0, sm1, sm2, sm3) = pac.PIO0.split(&mut pac.RESETS);
    let program = pio.install(&joybus::program()).ok().unwrap();
    let mut port_0 = JoybusPort::new(unsafe { program.share() }, sm0, PORT_PINS[0]);
    let mut port_1 = JoybusPort::new(unsafe { program.share() }, sm1, PORT_PINS[1]);
    let mut port_2 = JoybusPort::new(unsafe { program.share() }, sm2, PORT_PINS[2]);
    let mut port_3 = JoybusPort::new(program, sm3, PORT_PINS[3]);
    let mut ports: [&mut dyn ControllerPort; 4] =
        [&mut port_0, &mut port_1, &mut port_2, &mut port_3];

    let mut leds = [
        pins.gpio7.into_push_pull_output().into_dyn_pin(),
        pins.gpio5.into_push_pull_output().into_dyn_pin(),
        pins.gpio3.into_push_pull_output().into_dyn_pin(),
        pins.gpio1.into_push_pull_output().into_dyn_pin(),
    ];

    for led in &mut leds {
        let _ = led.set_low();
    }

    let usb_bus = hal::usb::UsbBus::new(
        pac.USBCTRL_REGS,
        pac.USBCTRL_DPRAM,
        clocks.usb_clock,
        true,
        &mut pac.RESETS,
    );
    let bus_allocator = UsbBusAllocator::new(usb_bus);
    let mut nintendo_class = WupClass::new(&bus_allocator);
    let mut usb_dev = UsbDeviceBuilder::new(&bus_allocator, UsbVidPid(0x057e, 0x0337))
        .strings(&[StringDescriptors::default()
            .manufacturer("Nintendo")
            .product("GameCube For Switch")])
        .unwrap()
        .usb_rev(UsbRev::Usb200)
        .device_class(0x00)
        .device_release(0x0100)
        .max_packet_size_0(64)
        .unwrap()
        .self_powered(true)
        .supports_remote_wakeup(true)
        .max_power(500)
        .unwrap()
        .build();

    let mut report = WupReport::new();
    let mut failed_polls = [MAX_FAILED_POLLS; 4];
    let timer = unsafe { &*rp2040_hal::pac::TIMER::PTR };
    let mut last_poll = timer.timerawl().read().bits();

    loop {
        usb_dev.poll(&mut [&mut nintendo_class]);

        let now = timer.timerawl().read().bits();

        if now.wrapping_sub(last_poll) >= 1_000 {
            last_poll = now;

            for port in &mut ports {
                port.start_poll();
            }

            while timer.timerawl().read().bits().wrapping_sub(now) < joybus::POLL_TIMEOUT_US {
                usb_dev.poll(&mut [&mut nintendo_class]);
                if ports.iter_mut().all(|port| port.is_ready()) {
                    break;
                }
            }

            for (i, port) in ports.iter_mut().enumerate() {
                if let Some(data) = port.read() {
                    failed_polls[i] = 0;
                    report.update_port(i, &data);
                    let _ = leds[i].set_high();
                } else if failed_polls[i] < MAX_FAILED_POLLS {
                    failed_polls[i] += 1;
                } else {
                    report.disconnect_port(i);
                    let _ = leds[i].set_low();
                }
            }

            if usb_dev.state() == UsbDeviceState::Configured {
                let _ = nintendo_class.write_report(&report);
            }
            usb_dev.poll(&mut [&mut nintendo_class]);
        }
    }
}
