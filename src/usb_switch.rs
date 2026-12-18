use usb_device::class_prelude::*;
use usb_device::control::{Recipient, Request, RequestType};
use usb_device::endpoint::{Endpoint, EndpointAddress, EndpointDirection, EndpointType};
use usb_device::Result;

const WUP_REPORT_SIZE: usize = 37;
const HID_REPORT_DESCRIPTOR_SIZE: u16 = 214;
const COMMAND_SIZE: usize = 5;
const ENDPOINT_IN_INDEX: usize = 1;
const ENDPOINT_OUT_INDEX: usize = 2;
const ENDPOINT_INTERVAL_MS: u8 = 1;
const CONNECTED_PORT: u8 = 0x10;

const DESCRIPTOR_TYPE_HID: u8 = 0x21;
const DESCRIPTOR_TYPE_REPORT: u8 = 0x22;
const HID_GET_REPORT: u8 = 0x01;
const HID_GET_IDLE: u8 = 0x02;
const HID_GET_PROTOCOL: u8 = 0x03;
const HID_SET_REPORT: u8 = 0x09;
const HID_SET_IDLE: u8 = 0x0A;
const HID_SET_PROTOCOL: u8 = 0x0B;
const INPUT_REPORT_VALUE: u16 = 0x0121;
const REPORT_PROTOCOL: u8 = 1;

#[repr(C, packed)]
pub struct WupReport {
    pub instruction: u8,
    pub ports: [[u8; 9]; 4],
}

impl WupReport {
    pub fn new() -> Self {
        Self {
            instruction: 0x21,
            ports: [[0x00, 0x00, 0x00, 128, 128, 128, 128, 0x00, 0x00]; 4],
        }
    }

    fn as_bytes(&self) -> &[u8; WUP_REPORT_SIZE] {
        unsafe { &*(self as *const Self as *const [u8; WUP_REPORT_SIZE]) }
    }

    pub fn update_port(&mut self, port_idx: usize, data: &crate::joybus::ControllerData) {
        let port = &mut self.ports[port_idx];
        port[0] = CONNECTED_PORT;

        let mut wup_b1 = data.buttons_1 & 0x0F;
        wup_b1 |= (data.buttons_2 & 0x0F) << 4;

        let mut wup_b2 = 0;
        if (data.buttons_1 & 0x10) != 0 {
            wup_b2 |= 0x01;
        }
        if (data.buttons_2 & 0x10) != 0 {
            wup_b2 |= 0x02;
        }
        if (data.buttons_2 & 0x20) != 0 {
            wup_b2 |= 0x04;
        }
        if (data.buttons_2 & 0x40) != 0 {
            wup_b2 |= 0x08;
        }

        port[1] = wup_b1;
        port[2] = wup_b2;
        port[3] = data.stick_x;
        port[4] = data.stick_y;
        port[5] = data.c_stick_x;
        port[6] = data.c_stick_y;
        port[7] = data.l_analog;
        port[8] = data.r_analog;
    }

    pub fn disconnect_port(&mut self, port_idx: usize) {
        let port = &mut self.ports[port_idx];
        port[0] = 0x00;
        port[1] = 0x00;
        port[2] = 0x00;
        port[3] = 128;
        port[4] = 128;
        port[5] = 128;
        port[6] = 128;
        port[7] = 0x00;
        port[8] = 0x00;
    }
}

pub struct WupClass<'a, B: UsbBus> {
    iface: InterfaceNumber,
    ep_in: EndpointIn<'a, B>,
    ep_out: EndpointOut<'a, B>,
    last_report: [u8; WUP_REPORT_SIZE],
    idle_rate: u8,
    protocol: u8,
}

impl<'a, B: UsbBus> WupClass<'a, B> {
    pub fn new(alloc: &'a UsbBusAllocator<B>) -> Self {
        Self {
            iface: alloc.interface(),
            ep_in: interrupt_endpoint(alloc, ENDPOINT_IN_INDEX, WUP_REPORT_SIZE),
            ep_out: interrupt_endpoint(alloc, ENDPOINT_OUT_INDEX, COMMAND_SIZE),
            last_report: *WupReport::new().as_bytes(),
            idle_rate: 0,
            protocol: REPORT_PROTOCOL,
        }
    }

    pub fn write_report(&mut self, report: &WupReport) -> Result<usize> {
        self.last_report = *report.as_bytes();
        self.ep_in.write(&self.last_report)
    }

    fn is_interface_request(&self, req: &Request) -> bool {
        req.recipient == Recipient::Interface && req.index == u8::from(self.iface) as u16
    }
}

fn interrupt_endpoint<B: UsbBus, D: EndpointDirection>(
    alloc: &UsbBusAllocator<B>,
    index: usize,
    size: usize,
) -> Endpoint<'_, B, D> {
    alloc
        .alloc(
            Some(EndpointAddress::from_parts(index, D::DIRECTION)),
            EndpointType::Interrupt,
            size as u16,
            ENDPOINT_INTERVAL_MS,
        )
        .unwrap()
}

const HID_DESCRIPTOR: [u8; 7] = [
    0x10,
    0x01,
    0x00,
    0x01,
    DESCRIPTOR_TYPE_REPORT,
    HID_REPORT_DESCRIPTOR_SIZE as u8,
    (HID_REPORT_DESCRIPTOR_SIZE >> 8) as u8,
];

static HID_REPORT_DESCRIPTOR: [u8; HID_REPORT_DESCRIPTOR_SIZE as usize] = [
    0x05, 0x05, 0x09, 0x00, 0xA1, 0x01, 0x85, 0x11, 0x19, 0x00, 0x2A, 0xFF, 0x00, 0x15, 0x00, 0x26,
    0xFF, 0x00, 0x75, 0x08, 0x95, 0x05, 0x91, 0x00, 0xC0, 0xA1, 0x01, 0x85, 0x21, 0x19, 0x00, 0x2A,
    0xFF, 0x00, 0x15, 0x00, 0x26, 0xFF, 0x00, 0x75, 0x08, 0x95, 0x25, 0x81, 0x00, 0xC0, 0xA1, 0x01,
    0x85, 0x12, 0x19, 0x00, 0x2A, 0xFF, 0x00, 0x15, 0x00, 0x26, 0xFF, 0x00, 0x75, 0x08, 0x95, 0x01,
    0x91, 0x00, 0xC0, 0xA1, 0x01, 0x85, 0x22, 0x19, 0x00, 0x2A, 0xFF, 0x00, 0x15, 0x00, 0x26, 0xFF,
    0x00, 0x75, 0x08, 0x95, 0x19, 0x81, 0x00, 0xC0, 0xA1, 0x01, 0x85, 0x13, 0x19, 0x00, 0x2A, 0xFF,
    0x00, 0x15, 0x00, 0x26, 0xFF, 0x00, 0x75, 0x08, 0x95, 0x01, 0x91, 0x00, 0xC0, 0xA1, 0x01, 0x85,
    0x23, 0x19, 0x00, 0x2A, 0xFF, 0x00, 0x15, 0x00, 0x26, 0xFF, 0x00, 0x75, 0x08, 0x95, 0x02, 0x81,
    0x00, 0xC0, 0xA1, 0x01, 0x85, 0x14, 0x19, 0x00, 0x2A, 0xFF, 0x00, 0x15, 0x00, 0x26, 0xFF, 0x00,
    0x75, 0x08, 0x95, 0x01, 0x91, 0x00, 0xC0, 0xA1, 0x01, 0x85, 0x24, 0x19, 0x00, 0x2A, 0xFF, 0x00,
    0x15, 0x00, 0x26, 0xFF, 0x00, 0x75, 0x08, 0x95, 0x02, 0x81, 0x00, 0xC0, 0xA1, 0x01, 0x85, 0x15,
    0x19, 0x00, 0x2A, 0xFF, 0x00, 0x15, 0x00, 0x26, 0xFF, 0x00, 0x75, 0x08, 0x95, 0x01, 0x91, 0x00,
    0xC0, 0xA1, 0x01, 0x85, 0x25, 0x19, 0x00, 0x2A, 0xFF, 0x00, 0x15, 0x00, 0x26, 0xFF, 0x00, 0x75,
    0x08, 0x95, 0x02, 0x81, 0x00, 0xC0,
];

impl<B: UsbBus> UsbClass<B> for WupClass<'_, B> {
    fn get_configuration_descriptors(&self, writer: &mut DescriptorWriter) -> Result<()> {
        writer.interface(self.iface, 3, 0, 0)?;

        writer.write(DESCRIPTOR_TYPE_HID, &HID_DESCRIPTOR)?;

        writer.endpoint(&self.ep_in)?;
        writer.endpoint(&self.ep_out)?;
        Ok(())
    }

    fn reset(&mut self) {
        self.idle_rate = 0;
        self.protocol = REPORT_PROTOCOL;
    }

    fn endpoint_out(&mut self, addr: EndpointAddress) {
        if addr == self.ep_out.address() {
            let mut command = [0u8; COMMAND_SIZE];
            let _ = self.ep_out.read(&mut command);
        }
    }

    fn control_in(&mut self, xfer: ControlIn<B>) {
        let req = *xfer.request();

        if !self.is_interface_request(&req) {
            return;
        }

        let _ = match (req.request_type, req.request) {
            (RequestType::Standard, Request::GET_DESCRIPTOR) => match (req.value >> 8) as u8 {
                DESCRIPTOR_TYPE_HID => xfer.accept(|buf| {
                    buf[0] = HID_DESCRIPTOR.len() as u8 + 2;
                    buf[1] = DESCRIPTOR_TYPE_HID;
                    buf[2..HID_DESCRIPTOR.len() + 2].copy_from_slice(&HID_DESCRIPTOR);
                    Ok(HID_DESCRIPTOR.len() + 2)
                }),
                DESCRIPTOR_TYPE_REPORT => xfer.accept_with_static(&HID_REPORT_DESCRIPTOR),
                _ => return,
            },
            (RequestType::Class, HID_GET_REPORT) if req.value == INPUT_REPORT_VALUE => {
                xfer.accept_with(&self.last_report)
            }
            (RequestType::Class, HID_GET_IDLE) => xfer.accept_with(&[self.idle_rate]),
            (RequestType::Class, HID_GET_PROTOCOL) => xfer.accept_with(&[self.protocol]),
            _ => return,
        };
    }

    fn control_out(&mut self, xfer: ControlOut<B>) {
        let req = *xfer.request();

        if !self.is_interface_request(&req) || req.request_type != RequestType::Class {
            return;
        }

        match req.request {
            HID_SET_REPORT => {}
            HID_SET_IDLE => self.idle_rate = (req.value >> 8) as u8,
            HID_SET_PROTOCOL => self.protocol = req.value as u8,
            _ => return,
        }
        let _ = xfer.accept();
    }
}
