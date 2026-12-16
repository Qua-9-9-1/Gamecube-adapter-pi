use rp2040_hal::pio::{
    InstalledProgram, PIOBuilder, PIOExt, PinDir, PinState, Running, Rx, ShiftDirection,
    StateMachine, StateMachineIndex, Tx, UninitStateMachine,
};

pub const POLL_TIMEOUT_US: u32 = 500;

// 125 MHz / 15.625 = 8 MHz, so 8 PIO cycles per microsecond
const CLOCK_DIVISOR: (u16, u8) = (15, 160);
const COMMAND_BITS: u8 = 25;
// 0x40 0x03 0x00 followed by the stop bit, left aligned
const POLL_COMMAND: u32 = 0x4003_0080;
const RESPONSE_BITS: u32 = 64;
const STOP_BIT: u32 = 1;
const RESPONSE_WORDS: usize = 3;

pub struct ControllerData {
    pub buttons_1: u8,
    pub buttons_2: u8,
    pub stick_x: u8,
    pub stick_y: u8,
    pub c_stick_x: u8,
    pub c_stick_y: u8,
    pub l_analog: u8,
    pub r_analog: u8,
}

pub trait ControllerPort {
    fn start_poll(&mut self);
    fn is_ready(&mut self) -> bool;
    fn read(&mut self) -> Option<ControllerData>;
}

pub struct JoybusPort<P: PIOExt, SM: StateMachineIndex> {
    sm: StateMachine<(P, SM), Running>,
    rx: Rx<(P, SM)>,
    tx: Tx<(P, SM)>,
    response: [u32; RESPONSE_WORDS],
    received: usize,
}

pub fn program() -> pio::Program<32> {
    pio_proc::pio_asm!(
        ".wrap_target",
        "    pull block",
        "tx_bit:",
        "    set pindirs, 1 [7]",
        "    out pindirs, 1 [15]",
        "    set pindirs, 0 [6]",
        "    jmp !osre tx_bit",
        "    pull block",
        "    mov x, osr",
        "rx_bit:",
        "    wait 0 pin 0 [15]",
        "    in pins, 1",
        "    wait 1 pin 0",
        "    jmp x-- rx_bit",
        "    wait 0 pin 0 [19]",
        "    in pins, 1",
        "    push block",
        ".wrap",
    )
    .program
}

impl<P: PIOExt, SM: StateMachineIndex> JoybusPort<P, SM> {
    pub fn new(program: InstalledProgram<P>, sm: UninitStateMachine<(P, SM)>, pin: u8) -> Self {
        let (mut sm, rx, tx) = PIOBuilder::from_installed_program(program)
            .set_pins(pin, 1)
            .out_pins(pin, 1)
            .in_pin_base(pin)
            .clock_divisor_fixed_point(CLOCK_DIVISOR.0, CLOCK_DIVISOR.1)
            .out_shift_direction(ShiftDirection::Left)
            .pull_threshold(COMMAND_BITS)
            .in_shift_direction(ShiftDirection::Left)
            .autopush(true)
            .build(sm);
        sm.set_pins([(pin, PinState::Low)]);
        sm.set_pindirs([(pin, PinDir::Input)]);

        Self {
            sm: sm.start(),
            rx,
            tx,
            response: [0; RESPONSE_WORDS],
            received: 0,
        }
    }
}

impl<P: PIOExt, SM: StateMachineIndex> ControllerPort for JoybusPort<P, SM> {
    fn start_poll(&mut self) {
        self.received = 0;
        // The program drives the line low when it shifts out a 1
        self.tx.write(!POLL_COMMAND);
        self.tx.write(RESPONSE_BITS - 1);
    }

    fn is_ready(&mut self) -> bool {
        while self.received < RESPONSE_WORDS {
            let Some(word) = self.rx.read() else {
                return false;
            };
            self.response[self.received] = word;
            self.received += 1;
        }
        true
    }

    fn read(&mut self) -> Option<ControllerData> {
        if !self.is_ready() {
            self.sm.restart();
            self.sm.clear_fifos();
            return None;
        }

        let high = self.response[0].to_be_bytes();
        let low = self.response[1].to_be_bytes();

        if self.response[2] != STOP_BIT || high[1] & 0x80 == 0 {
            return None;
        }

        Some(ControllerData {
            buttons_1: high[0],
            buttons_2: high[1],
            stick_x: high[2],
            stick_y: high[3],
            c_stick_x: low[0],
            c_stick_y: low[1],
            l_analog: low[2],
            r_analog: low[3],
        })
    }
}
