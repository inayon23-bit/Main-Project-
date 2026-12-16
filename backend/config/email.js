const nodemailer = require("nodemailer");

const transporter = nodemailer.createTransport({
  service: "gmail",
  disableFileAccess: true,
  disableUrlAccess: true,
  auth: {
    user: process.env.GMAIL_USER,
    pass: process.env.GMAIL_APP_PASSWORD
  }
});

const sendOTPEmail = async (email, otp) => {
  await transporter.sendMail({
    from: `"Pulse Telemedicine Center" <${process.env.GMAIL_USER}>`,
    to: email,
    subject: "Your Pulse Telemedicine Center Verification Code",
    text: `Your OTP is ${otp}. It will expire in 5 minutes. Do not share this code with anyone.`,
    html: `
      <div style="font-family:Arial,sans-serif;padding:20px;">
        <h2>Pulse Telemedicine Center</h2>
        <p>Your email verification code is:</p>
        <h1 style="letter-spacing:6px;">${otp}</h1>
        <p>This code will expire in 5 minutes.</p>
        <p>Please do not share this code with anyone.</p>
      </div>
    `
  });
};

const sendPasswordResetOTPEmail = async (email, otp) => {
  await transporter.sendMail({
    from: `"Pulse Telemedicine Center" <${process.env.GMAIL_USER}>`,
    to: email,
    subject: "Password Reset Code - Pulse Telemedicine Center",
    text: `Your password reset code is ${otp}. It will expire in 5 minutes. Do not share this code with anyone.`,
    html: `<div style="font-family:Arial,sans-serif;padding:20px;"><h2>Pulse Telemedicine Center</h2><p>Your password reset code is:</p><h1 style="letter-spacing:6px;">${otp}</h1><p>This code will expire in 5 minutes.</p><p>Do not share this code with anyone.</p></div>`
  });
};

module.exports = {
  transporter,
  sendOTPEmail,
  sendPasswordResetOTPEmail
};
