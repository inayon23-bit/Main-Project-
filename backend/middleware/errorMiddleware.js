const notFound = (req, res, next) => {
  const error = new Error("Route not found");
  error.status = 404;
  next(error);
};

const errorHandler = (error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  const statusCode = Number(error.status || error.statusCode || res.statusCode) || 500;
  const safeStatus = statusCode >= 400 && statusCode <= 599 ? statusCode : 500;

  const publicMessages = {
    400: "Invalid request",
    401: "Authentication required",
    403: "Access denied",
    404: "Resource not found",
    409: "Request conflicts with the current resource state",
    413: "Request payload too large",
    415: "Unsupported media type",
    422: "Invalid request data",
    429: "Too many requests"
  };

  console.error("[API Error]", {
    method: req.method,
    path: req.path,
    statusCode: safeStatus,
    errorName: error.name || "Error",
    errorMessage: error.message || "Unknown error"
  });

  res.status(safeStatus).json({
    success: false,
    message: safeStatus >= 500
      ? "Internal server error"
      : (publicMessages[safeStatus] || "Request could not be processed")
  });
};

module.exports = { notFound, errorHandler };
